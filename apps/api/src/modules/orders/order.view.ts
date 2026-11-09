import type { Prisma } from "../../generated/prisma/client";

type OrderRow = Prisma.OrderGetPayload<{
  include: {
    subOrders: { include: { items: true; seller: true } };
    events: true;
  };
}>;

/** O que a API devolve de um pedido. Nunca inclui o hash do e-mail nem dados do cartão. */
export function toOrderView(order: OrderRow) {
  return {
    id: order.id,
    status: order.status,
    gateway: order.gateway,
    paymentMethod: order.paymentMethod,
    totalCents: order.totalCents,
    capturedCents: order.capturedCents,
    refundedCents: order.refundedCents,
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
      commissionBps: subOrder.commissionBps,
      platformCents: subOrder.platformCents,
      sellerCents: subOrder.sellerCents,
      items: subOrder.items.map((item) => ({
        productId: item.productId,
        name: item.name,
        unitPriceCents: item.unitPriceCents,
        quantity: item.quantity,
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
