import { randomUUID } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import { cents } from "@checkout-demo/shared";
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
import { lockOrder, recordEvent } from "../orders/order-db";
import type { OrderStatus } from "../orders/order-status";
import { sellerRecipientFor } from "../orders/recipients";
import { BusinessRuleError } from "../../common/business-rule.error";
import {
  ACTIVE_PAYOUT_STATUSES,
  applyEarlyTransferOutcome,
  payoutAvailableAt,
} from "./payout-db";

/**
 * Pedidos cujo valor dos subpedidos aceitos já foi cobrado de fato: cartão
 * capturado ou Pix liquidado, com ou sem estornos depois.
 */
const PAYABLE: readonly OrderStatus[] = [
  "captured",
  "settled",
  "partially_refunded",
  "refunded",
];

const SCOPE = "payout";

export interface PayoutView {
  id: string;
  orderId: string;
  subOrderId: string;
  sellerId: string;
  status: string;
  amountCents: number;
  attempt: number;
  transferId: string | null;
  failureReason: string | null;
  transferredAt: Date | null;
}

/**
 * Repasse da parte do vendedor de um subpedido. O valor é a parte dele no
 * split menos o que já foi reservado para estorno, calculado numa transação
 * com o pedido travado (a mesma trava dos estornos, então os dois nunca se
 * cruzam). A chamada ao gateway leva a chave `payout:<id>:<tentativa>`: se a
 * resposta se perder, repetir a requisição (ou a tarefa periódica) conclui a
 * mesma transferência. O resultado só vale quando o webhook confirma.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
  ) {}

  async request(
    subOrderId: string,
    idempotencyKey: string,
  ): Promise<PayoutView> {
    const request = { subOrderId };
    const payoutId =
      (await findIdempotencyKey(this.prisma, {
        scope: SCOPE,
        key: idempotencyKey,
        request,
      })) ?? (await this.reserve(subOrderId, idempotencyKey, request));

    await this.send(payoutId);
    return this.get(payoutId);
  }

  async get(payoutId: string): Promise<PayoutView> {
    const payout = await this.prisma.payout.findUnique({
      where: { id: payoutId },
    });
    if (!payout) throw new NotFoundError("Repasse não encontrado");
    return toPayoutView(payout);
  }

  /** Repasses do vendedor, mais recentes primeiro. */
  async listBySeller(sellerId: string): Promise<PayoutView[]> {
    const payouts = await this.prisma.payout.findMany({
      where: { sellerId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return payouts.map(toPayoutView);
  }

  /** Envia ao gateway repasses que ficaram sem resposta (gateway fora na hora). */
  async retryPending(limit = 50): Promise<number> {
    const pending = await this.prisma.payout.findMany({
      where: { status: "transfer_requested", transferId: null },
      orderBy: { createdAt: "asc" },
      take: limit,
      select: { id: true },
    });
    let sent = 0;
    for (const payout of pending) {
      try {
        await this.send(payout.id);
        sent++;
      } catch (error) {
        const err = error as Error;
        this.logger.warn(
          `Repasse ${payout.id} adiado: ${err.name}: ${err.message}`,
        );
      }
    }
    return sent;
  }

  private async reserve(
    subOrderId: string,
    idempotencyKey: string,
    request: unknown,
  ): Promise<string> {
    const target = await this.prisma.subOrder.findUnique({
      where: { id: subOrderId },
      select: { orderId: true },
    });
    if (!target) throw new NotFoundError("Subpedido não encontrado");

    return this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, target.orderId);
      const subOrder = await tx.subOrder.findUniqueOrThrow({
        where: { id: subOrderId },
        include: { order: true, seller: true, payout: true },
      });
      const existing = subOrder.payout;
      const payoutId = existing?.id ?? randomUUID();

      // Depois da trava: a mesma chave repetida ao mesmo tempo espera a
      // primeira requisição e devolve o repasse dela.
      const claim = await claimIdempotencyKey(tx, {
        scope: SCOPE,
        key: idempotencyKey,
        request,
        resourceId: payoutId,
      });
      if (!claim.claimed) return claim.resourceId;

      if (existing && ACTIVE_PAYOUT_STATUSES.includes(existing.status)) {
        throw new ConflictError("Subpedido já tem repasse");
      }
      const { order } = subOrder;
      // Com split nativo, a parte do vendedor cai na carteira dele pela
      // própria cobrança, na data de crédito do provedor (decisão 8).
      if (
        this.gateways.forOrigin(order.gateway as GatewayName).capabilities
          .nativeSplit
      ) {
        throw new BusinessRuleError(
          409,
          "payout_by_split",
          "Repasse pelo split da cobrança: a parte do vendedor cai na carteira dele na data de crédito",
        );
      }
      if (
        subOrder.status !== "accepted" ||
        !PAYABLE.includes(order.status as OrderStatus)
      ) {
        throw new ConflictError("Subpedido ainda não pode ser repassado");
      }
      // Só depois da entrega e do arrependimento (e do prazo do vendedor):
      // até lá, a devolução é estornada antes de qualquer repasse.
      const availableAt = payoutAvailableAt({
        chargedAt: order.chargedAt,
        deliveredAt: subOrder.deliveredAt,
        payoutDelayDays: subOrder.seller.payoutDelayDays,
      });
      if (!availableAt || availableAt > new Date()) {
        throw new BusinessRuleError(
          409,
          "payout_not_available",
          availableAt
            ? `Repasse liberado a partir de ${formatDateBR(availableAt)}`
            : "Repasse liberado 7 dias depois da entrega; pedido ainda não entregue",
        );
      }
      const amount = subOrder.sellerCents - subOrder.refundedSellerCents;
      if (amount <= 0) throw new ConflictError("Nada a repassar");

      const gateway = order.gateway as GatewayName;
      const data = {
        amountCents: amount,
        status: "transfer_requested",
        // Na nova tentativa, o recebedor atual (o vendedor pode ter
        // corrigido a conta que recusou a transferência).
        recipientId: sellerRecipientFor(subOrder.seller, gateway),
        transferId: null,
        failureReason: null,
      };
      if (existing) {
        // Repasse recusado antes: nova tentativa, com outra chave no gateway.
        await tx.payout.update({
          where: { id: existing.id },
          data: { ...data, attempt: { increment: 1 } },
        });
      } else {
        await tx.payout.create({
          data: {
            ...data,
            id: payoutId,
            subOrderId,
            orderId: order.id,
            sellerId: subOrder.sellerId,
            gateway,
          },
        });
      }
      await recordEvent(tx, order.id, "payout.requested", {
        payoutId,
        subOrderId,
        amount,
      });
      return payoutId;
    });
  }

  private async send(payoutId: string): Promise<void> {
    const payout = await this.prisma.payout.findUniqueOrThrow({
      where: { id: payoutId },
    });
    if (payout.status !== "transfer_requested" || payout.transferId) return;
    const gateway = this.gateways.forOrigin(payout.gateway as GatewayName);
    const { chargeId } = await this.prisma.order.findUniqueOrThrow({
      where: { id: payout.orderId },
      select: { chargeId: true },
    });
    if (!chargeId) {
      throw new Error(`Pedido ${payout.orderId} sem cobrança para repassar`);
    }

    let transferId: string;
    try {
      const transfer = await withGatewayRetry(() =>
        gateway.transfer({
          recipientId: payout.recipientId,
          amount: cents(payout.amountCents),
          sourceChargeId: chargeId,
          idempotencyKey: `payout:${payout.id}:${payout.attempt}`,
        }),
      );
      transferId = transfer.id;
    } catch (error) {
      // Resultado desconhecido: o repasse fica pedido e é enviado de novo
      // na repetição (mesma chave) ou pela tarefa periódica.
      if (
        error instanceof GatewayUnavailableError ||
        error instanceof GatewayTimeoutError
      ) {
        throw error;
      }
      await this.fail(
        payout.id,
        payout.orderId,
        payout.attempt,
        error as Error,
      );
      throw error;
    }

    // Grava o id; quem conclui é o webhook (`payout-db.ts`). Se ele já
    // chegou, o resultado guardado é aplicado agora.
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payout.updateMany({
        where: {
          id: payout.id,
          attempt: payout.attempt,
          status: "transfer_requested",
          transferId: null,
        },
        data: { transferId },
      });
      if (count === 1) {
        await applyEarlyTransferOutcome(
          tx,
          payout.gateway as GatewayName,
          transferId,
        );
      }
    });
  }

  /** O gateway recusou o pedido de transferência. */
  private async fail(
    payoutId: string,
    orderId: string,
    attempt: number,
    error: Error,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.payout.updateMany({
        where: { id: payoutId, attempt, status: "transfer_requested" },
        data: { status: "failed", failureReason: error.name },
      });
      if (count === 1) {
        await recordEvent(tx, orderId, "payout.failed", {
          payoutId,
          reason: error.name,
        });
      }
    });
    this.logger.warn(`Repasse ${payoutId} recusado: ${error.name}`);
  }
}

function formatDateBR(date: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
  }).format(date);
}

function toPayoutView(payout: {
  id: string;
  orderId: string;
  subOrderId: string;
  sellerId: string;
  status: string;
  amountCents: number;
  attempt: number;
  transferId: string | null;
  failureReason: string | null;
  transferredAt: Date | null;
}): PayoutView {
  return {
    id: payout.id,
    orderId: payout.orderId,
    subOrderId: payout.subOrderId,
    sellerId: payout.sellerId,
    status: payout.status,
    amountCents: payout.amountCents,
    attempt: payout.attempt,
    transferId: payout.transferId,
    failureReason: payout.failureReason,
    transferredAt: payout.transferredAt,
  };
}
