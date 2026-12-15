import type { Prisma } from "../../generated/prisma/client";
import { payoutAvailableAt } from "../payouts/payout-db";

type OrderRow = Prisma.OrderGetPayload<{
  include: {
    subOrders: { include: { items: true; seller: true; payout: true } };
    events: true;
    refunds: { include: { allocations: true } };
  };
}>;

/**
 * O que a API devolve de um pedido. Nunca inclui o hash do e-mail nem dados
 * do cartão. `payoutBySplit`: o gateway de origem paga o vendedor pelo split
 * da cobrança (split nativo), sem repasse a pedir.
 */
export function toOrderView(
  order: OrderRow,
  { payoutBySplit }: { payoutBySplit: boolean },
) {
  return {
    id: order.id,
    status: order.status,
    gateway: order.gateway,
    paymentMethod: order.paymentMethod,
    totalCents: order.totalCents,
    capturedCents: order.capturedCents,
    refundedCents: order.refundedCents,
    couponCode: order.couponCode,
    discountCents: order.discountCents,
    failureReason: order.failureReason,
    pix:
      order.pixQrCode && order.pixExpiresAt
        ? { qrCode: order.pixQrCode, expiresAt: order.pixExpiresAt }
        : null,
    acceptanceDeadline: order.acceptanceDeadline,
    createdAt: order.createdAt,
    subOrders: order.subOrders.map((subOrder) => ({
      id: subOrder.id,
      sellerId: subOrder.sellerId,
      sellerName: subOrder.seller.name,
      status: subOrder.status,
      itemsCents: subOrder.itemsCents,
      shippingService: subOrder.shippingService,
      shippingCents: subOrder.shippingCents,
      shippingDays: subOrder.shippingDays,
      discountCents: subOrder.discountCents,
      totalCents: subOrder.platformCents + subOrder.sellerCents,
      commissionBps: subOrder.commissionBps,
      platformCents: subOrder.platformCents,
      sellerCents: subOrder.sellerCents,
      refundedCents:
        subOrder.refundedPlatformCents + subOrder.refundedSellerCents,
      shippedAt: subOrder.shippedAt,
      deliveredAt: subOrder.deliveredAt,
      /** O vendedor recebe pelo split da cobrança: não há repasse a pedir. */
      payoutBySplit,
      /** A partir de quando o repasse deste subpedido pode ser pedido. */
      payoutAvailableAt: payoutBySplit
        ? null
        : payoutAvailableAt({
            chargedAt: order.chargedAt,
            deliveredAt: subOrder.deliveredAt,
            payoutDelayDays: subOrder.seller.payoutDelayDays,
          }),
      payout: subOrder.payout
        ? {
            id: subOrder.payout.id,
            status: subOrder.payout.status,
            amountCents: subOrder.payout.amountCents,
            attempt: subOrder.payout.attempt,
            failureReason: subOrder.payout.failureReason,
            transferredAt: subOrder.payout.transferredAt,
          }
        : null,
      items: subOrder.items.map((item) => ({
        productId: item.productId,
        name: item.name,
        unitPriceCents: item.unitPriceCents,
        quantity: item.quantity,
      })),
    })),
    refunds: order.refunds.map((refund) => ({
      id: refund.id,
      status: refund.status,
      amountCents: refund.amountCents,
      failureReason: refund.failureReason,
      createdAt: refund.createdAt,
      allocations: refund.allocations.map((allocation) => ({
        subOrderId: allocation.subOrderId,
        amountCents: allocation.amountCents,
        platformCents: allocation.platformCents,
        sellerCents: allocation.sellerCents,
      })),
    })),
    events: order.events.map((event) => ({
      type: event.type,
      data: event.data,
      createdAt: event.createdAt,
    })),
  };
}

export type OrderView = ReturnType<typeof toOrderView>;
