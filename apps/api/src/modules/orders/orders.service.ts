import { createHash } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import {
  add,
  cents,
  multiply,
  splitCommission,
  ZERO,
} from "@checkout-demo/shared";
import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";
import { ConflictError, NotFoundError } from "../../common/domain-errors";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { GatewayRegistry } from "../../payments/gateway.registry";
import {
  GatewayTimeoutError,
  GatewayUnavailableError,
} from "../../payments/gateway.errors";
import type { GatewayName, PaymentMethod } from "../../payments/gateway.port";
import { withGatewayRetry } from "../../payments/retry";
import { buildSplit, totalOf } from "./order-split";
import { platformRecipientFor, sellerRecipientFor } from "./recipients";
import type { SubOrderShare } from "./order-split";
import {
  assertOrderTransition,
  assertSubOrderTransition,
  isResolved,
} from "./order-status";
import type { OrderStatus, SubOrderStatus } from "./order-status";
import { toOrderView } from "./order.view";
import type { OrderView } from "./order.view";

export interface CreateOrderInput {
  items: { productId: string; quantity: number }[];
  paymentMethod: PaymentMethod;
  cardToken?: string;
  buyerEmail: string;
}

const ORDER_INCLUDE = {
  subOrders: {
    include: { items: true, seller: true },
    orderBy: { sellerId: "asc" },
  },
  events: { orderBy: { createdAt: "asc" } },
} satisfies Prisma.OrderInclude;

type OrderWithRelations = Prisma.OrderGetPayload<{
  include: typeof ORDER_INCLUDE;
}>;
type Db = PrismaService | Prisma.TransactionClient;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /**
   * Cria o pedido e inicia o pagamento. Repetir com a mesma chave de
   * idempotência devolve o mesmo pedido, sem cobrar de novo.
   */
  async create(
    input: CreateOrderInput,
    idempotencyKey: string,
  ): Promise<OrderView> {
    const existing = await this.prisma.order.findUnique({
      where: { idempotencyKey },
    });
    if (existing) return this.get(existing.id);

    const orderId = await this.insertOrder(input, idempotencyKey);
    if (orderId === null) {
      // Outra requisição com a mesma chave criou o pedido ao mesmo tempo.
      const winner = await this.prisma.order.findUniqueOrThrow({
        where: { idempotencyKey },
      });
      return this.get(winner.id);
    }

    await this.startPayment(orderId, input);
    return this.get(orderId);
  }

  async get(orderId: string): Promise<OrderView> {
    return toOrderView(await this.load(this.prisma, orderId));
  }

  /** Pagamento confirmado pelo gateway (Pix). Repetido, não faz nada. */
  async handleChargePaid(chargeId: string): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { chargeId } });
    if (
      !order ||
      order.status !== "pending_payment" ||
      order.paymentMethod !== "pix"
    )
      return;

    await this.prisma.$transaction(async (tx) => {
      const moved = await this.moveOrder(
        tx,
        order.id,
        "pending_payment",
        "paid",
        {
          capturedCents: order.totalCents,
          acceptanceDeadline: this.acceptanceDeadline(),
        },
      );
      if (!moved) return;
      await this.moveSubOrders(
        tx,
        order.id,
        "awaiting_payment",
        "awaiting_acceptance",
      );
      await this.recordEvent(tx, order.id, "payment.paid", {
        amount: order.totalCents,
      });
    });
  }

  /** Pagamento recusado ou Pix vencido. Repetido, não faz nada. */
  async handleChargeFailed(chargeId: string, reason: string): Promise<void> {
    const order = await this.prisma.order.findUnique({ where: { chargeId } });
    if (!order || order.status !== "pending_payment") return;
    await this.markPaymentFailed(order.id, reason);
  }

  /** Aceite ou recusa do vendedor. Depois da última resposta, o pedido é liquidado. */
  async respond(
    sellerId: string,
    subOrderId: string,
    decision: "accept" | "decline",
  ): Promise<OrderView> {
    const subOrder = await this.prisma.subOrder.findUnique({
      where: { id: subOrderId },
    });
    if (!subOrder || subOrder.sellerId !== sellerId) {
      throw new NotFoundError("Subpedido não encontrado");
    }
    const to: SubOrderStatus = decision === "accept" ? "accepted" : "declined";
    assertSubOrderTransition(subOrder.status as SubOrderStatus, to);

    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.subOrder.updateMany({
        where: { id: subOrderId, status: "awaiting_acceptance" },
        data: { status: to, respondedAt: new Date() },
      });
      // Duas respostas ao mesmo tempo: só a primeira vale.
      if (count === 0) throw new ConflictError("Subpedido já respondido");
      await this.recordEvent(tx, subOrder.orderId, `sub_order.${to}`, {
        subOrderId,
        sellerId,
      });
    });

    await this.settleIfComplete(subOrder.orderId);
    return this.get(subOrder.orderId);
  }

  /**
   * Subpedidos sem resposta no prazo contam como recusa. Idempotente e seguro
   * com mais de uma instância rodando ao mesmo tempo.
   */
  async expireOverdue(now = new Date()): Promise<number> {
    const overdue = await this.prisma.subOrder.findMany({
      where: {
        status: "awaiting_acceptance",
        order: { acceptanceDeadline: { lt: now } },
      },
      select: { id: true, orderId: true, sellerId: true },
    });

    let expired = 0;
    for (const subOrder of overdue) {
      const changed = await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.subOrder.updateMany({
          where: { id: subOrder.id, status: "awaiting_acceptance" },
          data: { status: "expired", respondedAt: now },
        });
        if (count === 1) {
          await this.recordEvent(tx, subOrder.orderId, "sub_order.expired", {
            subOrderId: subOrder.id,
            sellerId: subOrder.sellerId,
          });
        }
        return count === 1;
      });
      if (changed) expired++;
    }
    await this.settlePending();
    return expired;
  }

  /**
   * Liquida pedidos com todas as respostas que ainda não foram liquidados
   * (por exemplo, porque o gateway estava fora na hora).
   */
  async settlePending(): Promise<void> {
    const orders = await this.prisma.order.findMany({
      where: {
        status: { in: ["authorized", "paid"] },
        subOrders: {
          none: { status: { in: ["awaiting_payment", "awaiting_acceptance"] } },
        },
      },
      select: { id: true },
    });
    for (const order of orders) {
      try {
        await this.settleIfComplete(order.id);
      } catch (error) {
        const err = error as Error;
        this.logger.warn(
          `Liquidação adiada (${order.id}): ${err.name}: ${err.message}`,
        );
      }
    }
  }

  /**
   * Com todos os vendedores respondidos: no cartão, captura só a parte aceita
   * (ou cancela a autorização se ninguém aceitou); no Pix, estorna a parte
   * recusada. As chamadas ao gateway têm chave fixa por pedido, então duas
   * liquidações simultâneas não cobram nem estornam duas vezes.
   */
  async settleIfComplete(orderId: string): Promise<void> {
    const order = await this.load(this.prisma, orderId);
    const statuses = order.subOrders.map(
      (subOrder) => subOrder.status as SubOrderStatus,
    );
    if (!statuses.every(isResolved)) return;
    if (!order.chargeId) return;

    const gatewayName = order.gateway as GatewayName;
    const gateway = this.gateways.forOrigin(gatewayName);
    const accepted = order.subOrders.filter(
      (subOrder) => subOrder.status === "accepted",
    );
    const rejected = order.subOrders.filter(
      (subOrder) => subOrder.status !== "accepted",
    );

    if (order.status === "authorized") {
      if (accepted.length === 0) {
        await withGatewayRetry(() =>
          gateway.cancel({
            chargeId: order.chargeId!,
            idempotencyKey: `order:${order.id}:cancel`,
          }),
        );
        await this.prisma.$transaction(async (tx) => {
          if (await this.moveOrder(tx, order.id, "authorized", "canceled")) {
            await this.recordEvent(tx, order.id, "payment.canceled", {
              reason: "no_seller_accepted",
            });
          }
        });
        return;
      }

      const shares = this.sharesOf(accepted, gatewayName);
      const amount = totalOf(shares);
      await withGatewayRetry(() =>
        gateway.capture({
          chargeId: order.chargeId!,
          amount,
          split: buildSplit(
            platformRecipientFor(this.env, gatewayName),
            shares,
          ),
          idempotencyKey: `order:${order.id}:capture`,
        }),
      );
      await this.prisma.$transaction(async (tx) => {
        if (
          await this.moveOrder(tx, order.id, "authorized", "captured", {
            capturedCents: amount,
          })
        ) {
          await this.recordEvent(tx, order.id, "payment.captured", {
            amount,
            released: order.totalCents - amount,
          });
        }
      });
      return;
    }

    if (order.status === "paid") {
      const refund = add(
        ZERO,
        ...rejected.map((subOrder) => cents(subOrder.itemsCents)),
      );
      if (refund === 0) {
        await this.prisma.$transaction(async (tx) => {
          if (await this.moveOrder(tx, order.id, "paid", "settled")) {
            await this.recordEvent(tx, order.id, "order.settled", null);
          }
        });
        return;
      }

      await withGatewayRetry(() =>
        gateway.refund({
          chargeId: order.chargeId!,
          amount: refund,
          idempotencyKey: `order:${order.id}:refund-rejected`,
        }),
      );
      const to: OrderStatus =
        refund === order.totalCents ? "refunded" : "partially_refunded";
      await this.prisma.$transaction(async (tx) => {
        if (
          await this.moveOrder(tx, order.id, "paid", to, {
            refundedCents: refund,
          })
        ) {
          await this.recordEvent(tx, order.id, "payment.refunded", {
            amount: refund,
            reason: "rejected_by_seller",
          });
        }
      });
    }
  }

  private async insertOrder(
    input: CreateOrderInput,
    idempotencyKey: string,
  ): Promise<string | null> {
    const productIds = [...new Set(input.items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds } },
      include: { seller: true },
    });
    if (products.length !== productIds.length)
      throw new NotFoundError("Produto não encontrado");

    // Um subpedido por vendedor, com o split calculado na hora do pedido.
    const bySeller = new Map<
      string,
      {
        commissionBps: number;
        items: { product: (typeof products)[number]; quantity: number }[];
      }
    >();
    for (const item of input.items) {
      const product = products.find(
        (candidate) => candidate.id === item.productId,
      )!;
      const group = bySeller.get(product.sellerId) ?? {
        commissionBps: product.seller.commissionBps,
        items: [],
      };
      group.items.push({ product, quantity: item.quantity });
      bySeller.set(product.sellerId, group);
    }

    const subOrders = [...bySeller.entries()].map(([sellerId, group]) => {
      const itemsCents = add(
        ZERO,
        ...group.items.map((item) =>
          multiply(cents(item.product.priceCents), item.quantity),
        ),
      );
      const { platform, seller } = splitCommission(
        itemsCents,
        group.commissionBps,
      );
      return {
        sellerId,
        status: "awaiting_payment",
        itemsCents,
        commissionBps: group.commissionBps,
        platformCents: platform,
        sellerCents: seller,
        items: {
          create: group.items.map((item) => ({
            productId: item.product.id,
            name: item.product.name,
            unitPriceCents: item.product.priceCents,
            quantity: item.quantity,
          })),
        },
      };
    });
    const total = add(
      ZERO,
      ...subOrders.map((subOrder) => subOrder.itemsCents),
    );

    try {
      const order = await this.prisma.order.create({
        data: {
          idempotencyKey,
          status: "pending_payment",
          gateway: this.gateways.forNewOrders().name,
          paymentMethod: input.paymentMethod,
          totalCents: total,
          buyerEmailHash: hashEmail(input.buyerEmail),
          subOrders: { create: subOrders },
          events: { create: { type: "order.created", data: { total } } },
        },
      });
      return order.id;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        return null;
      throw error;
    }
  }

  private async startPayment(
    orderId: string,
    input: CreateOrderInput,
  ): Promise<void> {
    const order = await this.load(this.prisma, orderId);
    const gatewayName = order.gateway as GatewayName;
    const gateway = this.gateways.forOrigin(gatewayName);
    const total = cents(order.totalCents);

    try {
      if (input.paymentMethod === "credit_card") {
        const charge = await withGatewayRetry(() =>
          gateway.authorizeCard({
            cardToken: input.cardToken!,
            amount: total,
            idempotencyKey: `order:${order.id}:authorize`,
          }),
        );
        if (charge.status !== "authorized") {
          await this.prisma.order.update({
            where: { id: order.id },
            data: { chargeId: charge.id },
          });
          await this.markPaymentFailed(
            order.id,
            charge.failureReason ?? "declined",
          );
          return;
        }
        await this.prisma.$transaction(async (tx) => {
          await this.moveOrder(tx, order.id, "pending_payment", "authorized", {
            chargeId: charge.id,
            acceptanceDeadline: this.acceptanceDeadline(),
          });
          await this.moveSubOrders(
            tx,
            order.id,
            "awaiting_payment",
            "awaiting_acceptance",
          );
          await this.recordEvent(tx, order.id, "payment.authorized", {
            amount: total,
          });
        });
        return;
      }

      // Pix: não há reserva, e o split teria de ir na criação, antes dos
      // aceites. Um estorno parcial depois tiraria de todos os recebedores,
      // não só de quem recusou. Por isso o Pix entra inteiro para a
      // plataforma, e cada vendedor recebe a parte dele por repasse (027-05).
      const charge = await withGatewayRetry(() =>
        gateway.createPixCharge({
          amount: total,
          split: buildSplit(platformRecipientFor(this.env, gatewayName), [
            { sellerRecipientId: "", platformCents: total, sellerCents: ZERO },
          ]),
          expiresInSeconds: this.env.PIX_EXPIRES_IN_SECONDS,
          idempotencyKey: `order:${order.id}:pix`,
        }),
      );
      await this.prisma.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: order.id },
          data: {
            chargeId: charge.id,
            pixQrCode: charge.pix?.qrCode ?? null,
            pixExpiresAt: charge.pix?.expiresAt ?? null,
          },
        });
        await this.recordEvent(tx, order.id, "pix.created", {
          expiresAt: charge.pix?.expiresAt ?? null,
        });
      });
    } catch (error) {
      if (
        error instanceof GatewayUnavailableError ||
        error instanceof GatewayTimeoutError
      ) {
        await this.markPaymentFailed(order.id, "gateway_unavailable");
        return;
      }
      throw error;
    }
  }

  private async markPaymentFailed(
    orderId: string,
    reason: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const moved = await this.moveOrder(
        tx,
        orderId,
        "pending_payment",
        "payment_failed",
        {
          failureReason: reason,
        },
      );
      if (!moved) return;
      await this.moveSubOrders(tx, orderId, "awaiting_payment", "canceled");
      await this.recordEvent(tx, orderId, "payment.failed", { reason });
    });
  }

  /** Transição condicional ao status atual. Devolve `false` se outra requisição já mudou o pedido. */
  private async moveOrder(
    tx: Db,
    orderId: string,
    from: OrderStatus,
    to: OrderStatus,
    data: Prisma.OrderUpdateManyMutationInput = {},
  ): Promise<boolean> {
    assertOrderTransition(from, to);
    const { count } = await tx.order.updateMany({
      where: { id: orderId, status: from },
      data: { ...data, status: to },
    });
    return count === 1;
  }

  private async moveSubOrders(
    tx: Db,
    orderId: string,
    from: SubOrderStatus,
    to: SubOrderStatus,
  ) {
    assertSubOrderTransition(from, to);
    await tx.subOrder.updateMany({
      where: { orderId, status: from },
      data: { status: to },
    });
  }

  private async recordEvent(
    tx: Db,
    orderId: string,
    type: string,
    data: Prisma.InputJsonValue | null,
  ) {
    await tx.orderEvent.create({
      data: { orderId, type, data: data ?? Prisma.JsonNull },
    });
  }

  private sharesOf(
    subOrders: OrderWithRelations["subOrders"],
    gateway: GatewayName,
  ): SubOrderShare[] {
    return subOrders.map((subOrder) => ({
      sellerRecipientId: sellerRecipientFor(subOrder.seller, gateway),
      platformCents: cents(subOrder.platformCents),
      sellerCents: cents(subOrder.sellerCents),
    }));
  }

  private acceptanceDeadline(): Date {
    return new Date(Date.now() + this.env.ACCEPTANCE_WINDOW_MINUTES * 60_000);
  }

  private async load(db: Db, orderId: string): Promise<OrderWithRelations> {
    const order = await db.order.findUnique({
      where: { id: orderId },
      include: ORDER_INCLUDE,
    });
    if (!order) throw new NotFoundError("Pedido não encontrado");
    return order;
  }
}

/** O e-mail do comprador não é guardado; só o hash (para o limite de cupom, 027-04). */
function hashEmail(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}
