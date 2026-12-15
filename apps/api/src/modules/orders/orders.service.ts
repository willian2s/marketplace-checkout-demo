import { createHash } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { add, cents, ZERO } from "@checkout-demo/shared";
import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";
import { ConflictError, NotFoundError } from "../../common/domain-errors";
import { BusinessRuleError } from "../../common/business-rule.error";
import { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import { GatewayRegistry } from "../../payments/gateway.registry";
import {
  GatewayTimeoutError,
  GatewayUnavailableError,
} from "../../payments/gateway.errors";
import type {
  GatewayEvent,
  GatewayName,
  PaymentMethod,
} from "../../payments/gateway.port";
import { withGatewayRetry } from "../../payments/retry";
import { CartService } from "../cart/cart.service";
import type { CartInput } from "../cart/cart.schema";
import {
  confirmCoupon,
  releaseCoupon,
  reserveCoupon,
} from "../coupons/coupon-db";
import { buildSplit, totalOf } from "./order-split";
import { platformRecipientFor, sellerRecipientFor } from "./recipients";
import type { SubOrderShare } from "./order-split";
import { assertSubOrderTransition, isResolved } from "./order-status";
import { moveOrder, moveSubOrders, recordEvent } from "./order-db";
import { applyTransferEvent } from "../payouts/payout-db";
import type { Db } from "./order-db";
import type { OrderStatus, SubOrderStatus } from "./order-status";
import { toOrderView } from "./order.view";
import type { OrderView } from "./order.view";

export interface CreateOrderInput extends CartInput {
  shipping: CartInput["shipping"] & { quoteId?: string };
  paymentMethod: PaymentMethod;
  cardToken?: string;
  buyerEmail: string;
}

const ORDER_INCLUDE = {
  subOrders: {
    include: { items: true, seller: true, payout: true },
    orderBy: { sellerId: "asc" },
  },
  events: { orderBy: { createdAt: "asc" } },
  refunds: { include: { allocations: true }, orderBy: { createdAt: "asc" } },
} satisfies Prisma.OrderInclude;

type OrderWithRelations = Prisma.OrderGetPayload<{
  include: typeof ORDER_INCLUDE;
}>;

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly cart: CartService,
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
    const order = await this.load(this.prisma, orderId);
    // Pedido de um gateway que saiu da configuração: sem split nativo.
    const payoutBySplit = this.gateways.has(order.gateway as GatewayName)
      ? this.gateways.forOrigin(order.gateway as GatewayName).capabilities
          .nativeSplit
      : false;
    return toOrderView(order, { payoutBySplit });
  }

  /**
   * Aplica um evento do gateway, dentro da transação que registrou o
   * webhook: o registro e o efeito acontecem juntos ou não acontecem. Toda
   * transição é condicional ao status atual, então evento repetido ou fora
   * de ordem não faz o pedido voltar de estado.
   */
  async applyGatewayEvent(
    tx: Prisma.TransactionClient,
    gateway: GatewayName,
    event: GatewayEvent,
  ): Promise<void> {
    switch (event.type) {
      case "charge.paid":
        return this.applyChargePaid(tx, gateway, event.chargeId, event.amount);
      case "charge.payment_failed":
        return this.applyChargeFailed(
          tx,
          gateway,
          event.chargeId,
          event.reason ?? "payment_failed",
        );
      // O repasse só é concluído (ou recusado) pelo webhook da transferência.
      case "transfer.paid":
        return applyTransferEvent(tx, gateway, event.transferId, "paid");
      case "transfer.failed":
        return applyTransferEvent(tx, gateway, event.transferId, "failed");
      // Captura, cancelamento e estorno partem da plataforma: o efeito já foi
      // aplicado com a resposta síncrona do gateway, e o webhook só confirma.
      case "charge.canceled":
      case "charge.refunded":
        return;
    }
  }

  /** Pix pago. No cartão, `charge.paid` vem da captura e já foi aplicado. */
  private async applyChargePaid(
    tx: Prisma.TransactionClient,
    gateway: GatewayName,
    chargeId: string,
    amount: number,
  ): Promise<void> {
    const order = await tx.order.findFirst({ where: { chargeId, gateway } });
    if (
      !order ||
      order.status !== "pending_payment" ||
      order.paymentMethod !== "pix"
    )
      return;
    if (amount !== order.totalCents) {
      this.logger.warn(
        `Pix ${order.id} pago com valor diferente do pedido; ignorado`,
      );
      return;
    }

    const moved = await moveOrder(tx, order.id, "pending_payment", "paid", {
      capturedCents: order.totalCents,
      chargedAt: new Date(),
      acceptanceDeadline: this.acceptanceDeadline(),
    });
    if (!moved) return;
    await moveSubOrders(
      tx,
      order.id,
      "awaiting_payment",
      "awaiting_acceptance",
    );
    await confirmCoupon(tx, order.id);
    await recordEvent(tx, order.id, "payment.paid", {
      amount: order.totalCents,
    });
  }

  /** Pagamento recusado ou Pix vencido. */
  private async applyChargeFailed(
    tx: Prisma.TransactionClient,
    gateway: GatewayName,
    chargeId: string,
    reason: string,
  ): Promise<void> {
    const order = await tx.order.findFirst({ where: { chargeId, gateway } });
    if (!order || order.status !== "pending_payment") return;
    await this.markPaymentFailed(tx, order.id, reason);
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
      await recordEvent(tx, subOrder.orderId, `sub_order.${to}`, {
        subOrderId,
        sellerId,
      });
    });

    try {
      await this.settleIfComplete(subOrder.orderId);
    } catch (error) {
      // A resposta do vendedor já valeu; a liquidação fica para a tarefa
      // periódica (`settlePending`). Acontece com o gateway fora e no Asaas,
      // que só aceita o estorno parcial do cartão no dia seguinte.
      if (
        !(error instanceof GatewayUnavailableError) &&
        !(error instanceof GatewayTimeoutError)
      )
        throw error;
      const err = error as Error;
      this.logger.warn(
        `Liquidação adiada (${subOrder.orderId}): ${err.name}: ${err.message}`,
      );
    }
    return this.get(subOrder.orderId);
  }

  /** O vendedor informa o envio de um subpedido aceito e já cobrado. */
  async ship(sellerId: string, subOrderId: string): Promise<OrderView> {
    const subOrder = await this.prisma.subOrder.findUnique({
      where: { id: subOrderId },
      include: { order: true },
    });
    if (!subOrder || subOrder.sellerId !== sellerId) {
      throw new NotFoundError("Subpedido não encontrado");
    }
    if (subOrder.status !== "accepted" || !subOrder.order.chargedAt) {
      throw new ConflictError("Subpedido ainda não pode ser enviado");
    }
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.subOrder.updateMany({
        where: { id: subOrderId, shippedAt: null },
        data: { shippedAt: new Date() },
      });
      if (count === 0) throw new ConflictError("Subpedido já enviado");
      await recordEvent(tx, subOrder.orderId, "sub_order.shipped", {
        subOrderId,
        sellerId,
      });
    });
    return this.get(subOrder.orderId);
  }

  /**
   * Entrega confirmada: abre os 7 dias do direito de arrependimento. Na
   * demonstração, simulada; num sistema real, pelo rastreio da transportadora.
   */
  async markDelivered(subOrderId: string): Promise<OrderView> {
    const subOrder = await this.prisma.subOrder.findUnique({
      where: { id: subOrderId },
    });
    if (!subOrder) throw new NotFoundError("Subpedido não encontrado");
    if (!subOrder.shippedAt) {
      throw new ConflictError("Subpedido ainda não enviado");
    }
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.subOrder.updateMany({
        where: { id: subOrderId, deliveredAt: null },
        data: { deliveredAt: new Date() },
      });
      if (count === 0) throw new ConflictError("Subpedido já entregue");
      await recordEvent(tx, subOrder.orderId, "sub_order.delivered", {
        subOrderId,
        sellerId: subOrder.sellerId,
      });
    });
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
          await recordEvent(tx, subOrder.orderId, "sub_order.expired", {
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
   * Com todos os vendedores respondidos: na autorização, captura só a parte
   * aceita (ou cancela a autorização se ninguém aceitou); no que já foi
   * cobrado (Pix, ou cartão sem captura adiada), estorna a parte recusada.
   * As chamadas ao gateway têm chave fixa por pedido, então duas liquidações
   * simultâneas não cobram nem estornam duas vezes.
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
          if (await moveOrder(tx, order.id, "authorized", "canceled")) {
            await releaseCoupon(tx, order.id);
            await recordEvent(tx, order.id, "payment.canceled", {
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
          await moveOrder(tx, order.id, "authorized", "captured", {
            capturedCents: amount,
            chargedAt: new Date(),
          })
        ) {
          await recordEvent(tx, order.id, "payment.captured", {
            amount,
            released: order.totalCents - amount,
          });
        }
      });
      return;
    }

    if (order.status === "paid") {
      // O comprador recebe de volta o que pagou pelo subpedido: produtos,
      // frete e a parte do desconto que caiu nele.
      const refund = add(
        ZERO,
        ...rejected.map((subOrder) =>
          cents(subOrder.platformCents + subOrder.sellerCents),
        ),
      );
      if (refund === 0) {
        await this.prisma.$transaction(async (tx) => {
          if (await moveOrder(tx, order.id, "paid", "settled")) {
            await recordEvent(tx, order.id, "order.settled", null);
          }
        });
        return;
      }

      // Com split nativo, a parte de cada vendedor recusado já está na
      // carteira dele e volta de lá; a plataforma devolve a comissão.
      const refundSplit = gateway.capabilities.nativeSplit
        ? rejected
            .filter((subOrder) => subOrder.sellerCents > 0)
            .map((subOrder) => ({
              recipientId: sellerRecipientFor(subOrder.seller, gatewayName),
              amount: cents(subOrder.sellerCents),
            }))
        : undefined;
      await withGatewayRetry(() =>
        gateway.refund({
          chargeId: order.chargeId!,
          amount: refund,
          split: refundSplit,
          alreadyRefunded: cents(order.refundedCents),
          idempotencyKey: `order:${order.id}:refund-rejected`,
        }),
      );
      const to: OrderStatus =
        refund === order.totalCents ? "refunded" : "partially_refunded";
      await this.prisma.$transaction(async (tx) => {
        if (
          await moveOrder(tx, order.id, "paid", to, {
            refundedCents: refund,
          })
        ) {
          // Ninguém aceitou: o pedido acabou sem entrega, o cupom volta.
          if (to === "refunded") await releaseCoupon(tx, order.id);
          await recordEvent(tx, order.id, "payment.refunded", {
            amount: refund,
            reason: "rejected_by_seller",
          });
        }
      });
    }
  }

  /**
   * Calcula o carrinho de novo no servidor (preço, frete e cupom; o cliente
   * nunca manda valor) e grava o pedido com um subpedido por vendedor. O uso
   * do cupom é reservado na mesma transação: se o cupom esgotou, o pedido não
   * existe.
   */
  private async insertOrder(
    input: CreateOrderInput,
    idempotencyKey: string,
  ): Promise<string | null> {
    const cart = await this.cart.price(input);
    if (!cart.paymentMethods.includes(input.paymentMethod)) {
      const without = cart.packages
        .filter((pkg) => !pkg.acceptsPix)
        .map((pkg) => pkg.sellerName)
        .join(", ");
      throw new BusinessRuleError(
        422,
        "payment_method_unavailable",
        `Pix indisponível neste carrinho (${without} não aceita Pix); pague com cartão`,
      );
    }
    if (input.shipping.quoteId) {
      await this.cart.assertQuote(input.shipping.quoteId, cart);
    }
    const buyerEmailHash = hashEmail(input.buyerEmail);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const order = await tx.order.create({
          data: {
            idempotencyKey,
            status: "pending_payment",
            gateway: this.gateways.forNewOrders().name,
            paymentMethod: input.paymentMethod,
            totalCents: cart.totalCents,
            discountCents: cart.discountCents,
            couponCode: cart.coupon?.code ?? null,
            buyerEmailHash,
            subOrders: {
              create: cart.packages.map((pkg) => ({
                sellerId: pkg.sellerId,
                status: "awaiting_payment",
                itemsCents: pkg.itemsCents,
                shippingService: pkg.shippingService,
                shippingCents: pkg.shippingCents,
                shippingDays: pkg.shippingDays,
                discountCents: pkg.discountCents,
                commissionBps: pkg.commissionBps,
                platformCents: pkg.platformCents,
                sellerCents: pkg.sellerCents,
                items: {
                  create: pkg.lines.map((line) => ({
                    productId: line.productId,
                    name: line.name,
                    unitPriceCents: line.unitPriceCents,
                    quantity: line.quantity,
                  })),
                },
              })),
            },
            events: {
              create: {
                type: "order.created",
                data: {
                  total: cart.totalCents,
                  items: cart.itemsCents,
                  shipping: cart.shippingCents,
                  discount: cart.discountCents,
                  coupon: cart.coupon?.code ?? null,
                },
              },
            },
          },
        });
        if (cart.coupon) {
          await reserveCoupon(tx, {
            code: cart.coupon.code,
            orderId: order.id,
            buyerEmailHash,
            discountCents: cart.discountCents,
          });
        }
        return order.id;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        // Única chave única que pode colidir aqui: a de idempotência.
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
      if (
        input.paymentMethod === "credit_card" &&
        !gateway.capabilities.deferredCapture
      ) {
        await this.chargeCardNow(order, input.cardToken!);
        return;
      }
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
          await this.prisma.$transaction((tx) =>
            this.markPaymentFailed(
              tx,
              order.id,
              charge.failureReason ?? "declined",
            ),
          );
          return;
        }
        await this.prisma.$transaction(async (tx) => {
          await moveOrder(tx, order.id, "pending_payment", "authorized", {
            chargeId: charge.id,
            acceptanceDeadline: this.acceptanceDeadline(),
          });
          await moveSubOrders(
            tx,
            order.id,
            "awaiting_payment",
            "awaiting_acceptance",
          );
          await confirmCoupon(tx, order.id);
          await recordEvent(tx, order.id, "payment.authorized", {
            amount: total,
          });
        });
        return;
      }

      // Pix: não há reserva, e o split vai na criação, antes dos aceites.
      // Sem split nativo, um estorno parcial depois tiraria de todos os
      // recebedores, não só de quem recusou: o Pix entra inteiro para a
      // plataforma, e cada vendedor recebe a parte dele por repasse (027-05).
      // Com split nativo, o estorno diz de quem sai, e o split vai completo.
      const charge = await withGatewayRetry(() =>
        gateway.createPixCharge({
          amount: total,
          split: gateway.capabilities.nativeSplit
            ? this.fullSplit(order)
            : buildSplit(platformRecipientFor(this.env, gatewayName), [
                {
                  sellerRecipientId: "",
                  platformCents: total,
                  sellerCents: ZERO,
                },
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
        await recordEvent(tx, order.id, "pix.created", {
          expiresAt: charge.pix?.expiresAt ?? null,
        });
      });
    } catch (error) {
      if (
        error instanceof GatewayUnavailableError ||
        error instanceof GatewayTimeoutError
      ) {
        await this.prisma.$transaction((tx) =>
          this.markPaymentFailed(tx, order.id, "gateway_unavailable"),
        );
        return;
      }
      throw error;
    }
  }

  /**
   * Gateway sem captura adiada: cobra o cartão na hora, com o split de todos
   * os vendedores. O pedido fica `paid`, como o Pix pago: o aceite não
   * captura nada, e a recusa vira estorno da parte do vendedor.
   */
  private async chargeCardNow(
    order: OrderWithRelations,
    cardToken: string,
  ): Promise<void> {
    const gateway = this.gateways.forOrigin(order.gateway as GatewayName);
    const total = cents(order.totalCents);
    const charge = await withGatewayRetry(() =>
      gateway.chargeCard({
        cardToken,
        amount: total,
        split: this.fullSplit(order),
        idempotencyKey: `order:${order.id}:charge`,
      }),
    );
    if (charge.status !== "paid") {
      await this.prisma.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: order.id },
          data: { chargeId: charge.id },
        });
        await this.markPaymentFailed(
          tx,
          order.id,
          charge.failureReason ?? "declined",
        );
      });
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      const moved = await moveOrder(tx, order.id, "pending_payment", "paid", {
        chargeId: charge.id,
        capturedCents: total,
        chargedAt: new Date(),
        acceptanceDeadline: this.acceptanceDeadline(),
      });
      if (!moved) return;
      await moveSubOrders(
        tx,
        order.id,
        "awaiting_payment",
        "awaiting_acceptance",
      );
      await confirmCoupon(tx, order.id);
      await recordEvent(tx, order.id, "payment.paid", {
        amount: total,
        method: "credit_card",
      });
    });
  }

  /** Split com todos os subpedidos, para cobrar antes dos aceites. */
  private fullSplit(order: OrderWithRelations) {
    const gatewayName = order.gateway as GatewayName;
    return buildSplit(
      platformRecipientFor(this.env, gatewayName),
      this.sharesOf(order.subOrders, gatewayName),
    );
  }

  private async markPaymentFailed(
    tx: Prisma.TransactionClient,
    orderId: string,
    reason: string,
  ): Promise<void> {
    const moved = await moveOrder(
      tx,
      orderId,
      "pending_payment",
      "payment_failed",
      { failureReason: reason },
    );
    if (!moved) return;
    await moveSubOrders(tx, orderId, "awaiting_payment", "canceled");
    await releaseCoupon(tx, orderId);
    await recordEvent(tx, orderId, "payment.failed", { reason });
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

/** O e-mail do comprador não é guardado; só o hash (para o limite por comprador do cupom). */
function hashEmail(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
}
