import { randomUUID } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import { add, cents, ZERO } from "@checkout-demo/shared";
import type { Cents } from "@checkout-demo/shared";
import {
  claimIdempotencyKey,
  findIdempotencyKey,
} from "../../common/idempotency";
import { ConflictError, NotFoundError } from "../../common/domain-errors";
import { PrismaService } from "../../prisma/prisma.service";
import { GatewayRegistry } from "../../payments/gateway.registry";
import {
  GatewayTimeoutError,
  GatewayUnavailableError,
} from "../../payments/gateway.errors";
import type { GatewayName } from "../../payments/gateway.port";
import { withGatewayRetry } from "../../payments/retry";
import { lockOrder, moveOrder, recordEvent } from "../orders/order-db";
import type { OrderStatus } from "../orders/order-status";
import { OrdersService } from "../orders/orders.service";
import { ACTIVE_PAYOUT_STATUSES } from "../payouts/payout-db";
import { sellerRecipientFor } from "../orders/recipients";
import type { OrderView } from "../orders/order.view";
import {
  allocateRefund,
  RefundLimitError,
  remainingOf,
} from "./refund-allocation";
import type { RefundShare } from "./refund-allocation";

export interface CreateRefundInput {
  /** Sem subpedido: estorna o saldo inteiro do pedido. */
  subOrderId?: string;
  /** Sem valor: o saldo inteiro do subpedido. */
  amountCents?: number;
}

export interface RefundResult {
  refund: OrderView["refunds"][number];
  order: OrderView;
}

/** Pedidos com valor capturado e saldo para estornar. */
const REFUNDABLE: readonly OrderStatus[] = [
  "captured",
  "settled",
  "partially_refunded",
];

const SCOPE = "refund";

/**
 * Estornos. O valor é reservado antes de chamar o gateway (estorno
 * `pending`), numa transação com o pedido travado, então dois estornos ao
 * mesmo tempo não passam do saldo. A chamada ao gateway leva a chave
 * `refund:<id>`: se a resposta se perder, repetir a requisição (ou a tarefa
 * periódica) conclui o mesmo estorno, sem estornar duas vezes.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly orders: OrdersService,
  ) {}

  async create(
    orderId: string,
    input: CreateRefundInput,
    idempotencyKey: string,
  ): Promise<RefundResult> {
    const request = {
      orderId,
      subOrderId: input.subOrderId ?? null,
      amountCents: input.amountCents ?? null,
    };
    const refundId =
      (await findIdempotencyKey(this.prisma, {
        scope: SCOPE,
        key: idempotencyKey,
        request,
      })) ?? (await this.reserve(orderId, input, idempotencyKey, request));

    await this.complete(refundId);
    return this.result(refundId);
  }

  /** Conclui estornos que ficaram pendentes (gateway fora na hora). */
  async retryPending(limit = 50): Promise<number> {
    const pending = await this.prisma.refund.findMany({
      where: { status: "pending" },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true },
    });
    let completed = 0;
    for (const refund of pending) {
      try {
        await this.complete(refund.id);
        completed++;
      } catch (error) {
        const err = error as Error;
        this.logger.warn(
          `Estorno ${refund.id} adiado: ${err.name}: ${err.message}`,
        );
      }
    }
    return completed;
  }

  private async reserve(
    orderId: string,
    input: CreateRefundInput,
    idempotencyKey: string,
    request: unknown,
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const refundId = randomUUID();
      // Depois da trava: uma segunda requisição com a mesma chave espera a
      // primeira terminar e devolve o estorno dela.
      const claim = await claimIdempotencyKey(tx, {
        scope: SCOPE,
        key: idempotencyKey,
        request,
        resourceId: refundId,
      });
      if (!claim.claimed) return claim.resourceId;

      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: { subOrders: { include: { payout: true } } },
      });
      if (!order) throw new NotFoundError("Pedido não encontrado");
      if (!REFUNDABLE.includes(order.status as OrderStatus)) {
        throw new ConflictError(
          `Pedido não pode ser estornado no status ${order.status}`,
        );
      }

      // Só subpedidos aceitos foram cobrados de fato; as recusas já foram
      // liberadas (cartão) ou estornadas na liquidação (Pix).
      const accepted = order.subOrders.filter(
        (subOrder) => subOrder.status === "accepted",
      );
      let lines: (RefundShare & { subOrderId: string })[];
      if (input.subOrderId) {
        const subOrder = order.subOrders.find(
          (candidate) => candidate.id === input.subOrderId,
        );
        if (!subOrder) throw new NotFoundError("Subpedido não encontrado");
        if (subOrder.status !== "accepted") {
          throw new ConflictError("Subpedido sem valor cobrado");
        }
        const amount =
          input.amountCents === undefined
            ? remainingOf(subOrder).total
            : cents(input.amountCents);
        lines = [
          { subOrderId: subOrder.id, ...allocateRefund(subOrder, amount) },
        ];
      } else {
        lines = accepted
          .filter((subOrder) => remainingOf(subOrder).total > 0)
          .map((subOrder) => ({
            subOrderId: subOrder.id,
            ...allocateRefund(subOrder, remainingOf(subOrder).total),
          }));
      }
      // A parte do vendedor já repassada (ou em repasse) não está mais com a
      // plataforma: estornar dela exigiria cobrar o vendedor de volta, fora
      // do escopo da demonstração. Com split nativo não há repasse: o
      // estorno tira a parte do vendedor da carteira dele.
      for (const line of lines) {
        const payout = order.subOrders.find(
          (subOrder) => subOrder.id === line.subOrderId,
        )?.payout;
        if (
          line.seller > 0 &&
          payout &&
          ACTIVE_PAYOUT_STATUSES.includes(payout.status)
        ) {
          throw new ConflictError(
            "Subpedido já repassado ao vendedor; estorno exige devolução dele",
          );
        }
      }
      const total: Cents = add(ZERO, ...lines.map((line) => line.amount));
      if (total === 0) throw new RefundLimitError("Nada a estornar");

      // A soma das reservas nunca passa do que cada um recebeu: além da
      // conta acima, o banco tem um CHECK nas colunas de estorno.
      for (const line of lines) {
        await tx.subOrder.update({
          where: { id: line.subOrderId },
          data: {
            refundedPlatformCents: { increment: line.platform },
            refundedSellerCents: { increment: line.seller },
          },
        });
      }
      await tx.refund.create({
        data: {
          id: refundId,
          orderId,
          status: "pending",
          amountCents: total,
          allocations: {
            create: lines.map((line) => ({
              subOrderId: line.subOrderId,
              amountCents: line.amount,
              platformCents: line.platform,
              sellerCents: line.seller,
            })),
          },
        },
      });
      await recordEvent(tx, orderId, "refund.requested", {
        refundId,
        amount: total,
      });
      return refundId;
    });
  }

  private async complete(refundId: string): Promise<void> {
    const refund = await this.prisma.refund.findUnique({
      where: { id: refundId },
      include: {
        order: true,
        allocations: { include: { subOrder: { include: { seller: true } } } },
      },
    });
    if (!refund) throw new NotFoundError("Estorno não encontrado");
    if (refund.status !== "pending") return;
    const { order } = refund;
    const gatewayName = order.gateway as GatewayName;
    const gateway = this.gateways.forOrigin(gatewayName);

    // Um estorno de cada vez por pedido, do mais antigo para o mais novo: o
    // `alreadyRefunded` abaixo só é exato assim. Os de trás ficam pendentes
    // e são concluídos na vez deles (tarefa periódica).
    const older = await this.prisma.refund.findFirst({
      where: {
        orderId: order.id,
        status: "pending",
        OR: [
          { createdAt: { lt: refund.createdAt } },
          { createdAt: refund.createdAt, id: { lt: refund.id } },
        ],
      },
      select: { id: true },
    });
    if (older) return;

    const split = gateway.capabilities.nativeSplit
      ? refund.allocations
          .filter((allocation) => allocation.sellerCents > 0)
          .map((allocation) => ({
            recipientId: sellerRecipientFor(
              allocation.subOrder.seller,
              gatewayName,
            ),
            amount: cents(allocation.sellerCents),
          }))
      : undefined;
    const { refundedCents } = await this.prisma.order.findUniqueOrThrow({
      where: { id: order.id },
      select: { refundedCents: true },
    });

    try {
      await withGatewayRetry(() =>
        gateway.refund({
          chargeId: order.chargeId!,
          amount: cents(refund.amountCents),
          split,
          alreadyRefunded: cents(refundedCents),
          idempotencyKey: `refund:${refund.id}`,
        }),
      );
    } catch (error) {
      // Resultado desconhecido: o estorno fica reservado e é concluído na
      // repetição (mesma chave) ou pela tarefa periódica.
      if (
        error instanceof GatewayUnavailableError ||
        error instanceof GatewayTimeoutError
      ) {
        throw error;
      }
      await this.fail(refund.id, order.id, error as Error);
      throw error;
    }

    await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, order.id);
      const { count } = await tx.refund.updateMany({
        where: { id: refund.id, status: "pending" },
        data: { status: "succeeded" },
      });
      if (count === 0) return; // outra execução já concluiu

      const current = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      const refunded = current.refundedCents + refund.amountCents;
      const to: OrderStatus =
        refunded === current.capturedCents ? "refunded" : "partially_refunded";
      const moved = await moveOrder(
        tx,
        order.id,
        current.status as OrderStatus,
        to,
        { refundedCents: refunded },
      );
      if (!moved) throw new ConflictError("Pedido mudou durante o estorno");
      await recordEvent(tx, order.id, "payment.refunded", {
        refundId: refund.id,
        amount: refund.amountCents,
        reason: "requested",
      });
    });
  }

  /** O gateway recusou: devolve a reserva para o saldo. */
  private async fail(
    refundId: string,
    orderId: string,
    error: Error,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const { count } = await tx.refund.updateMany({
        where: { id: refundId, status: "pending" },
        data: { status: "failed", failureReason: error.name },
      });
      if (count === 0) return;
      const allocations = await tx.refundAllocation.findMany({
        where: { refundId },
      });
      for (const allocation of allocations) {
        await tx.subOrder.update({
          where: { id: allocation.subOrderId },
          data: {
            refundedPlatformCents: { decrement: allocation.platformCents },
            refundedSellerCents: { decrement: allocation.sellerCents },
          },
        });
      }
      await recordEvent(tx, orderId, "refund.failed", {
        refundId,
        reason: error.name,
      });
    });
    this.logger.warn(`Estorno ${refundId} recusado: ${error.name}`);
  }

  private async result(refundId: string): Promise<RefundResult> {
    const { orderId } = await this.prisma.refund.findUniqueOrThrow({
      where: { id: refundId },
      select: { orderId: true },
    });
    const order = await this.orders.get(orderId);
    const refund = order.refunds.find((candidate) => candidate.id === refundId);
    if (!refund) throw new NotFoundError("Estorno não encontrado");
    return { refund, order };
  }
}
