import { Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { GatewayRegistry } from "../../payments/gateway.registry";
import type { GatewayName } from "../../payments/gateway.port";
import { payoutAvailableAt } from "../payouts/payout-db";
import { OrdersService } from "./orders.service";

/**
 * Painel do vendedor. Na demonstração não há login: o vendedor é escolhido
 * numa lista. Num sistema real, o `sellerId` vem da sessão, nunca da URL.
 */
@Controller("sellers/:sellerId/sub-orders")
export class SellerOrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
  ) {}

  /** O gateway de origem paga o vendedor pelo split da cobrança. */
  private payoutBySplit(gateway: string): boolean {
    const name = gateway as GatewayName;
    return (
      this.gateways.has(name) &&
      this.gateways.forOrigin(name).capabilities.nativeSplit
    );
  }

  @Get()
  async list(@Param("sellerId") sellerId: string) {
    const subOrders = await this.prisma.subOrder.findMany({
      where: { sellerId },
      orderBy: { order: { createdAt: "desc" } },
      take: 50,
      include: {
        items: true,
        seller: { select: { payoutDelayDays: true } },
        payout: true,
        order: {
          select: {
            id: true,
            status: true,
            acceptanceDeadline: true,
            chargedAt: true,
            gateway: true,
          },
        },
      },
    });
    return subOrders.map((subOrder) => {
      const payoutBySplit = this.payoutBySplit(subOrder.order.gateway);
      return {
        id: subOrder.id,
        orderId: subOrder.order.id,
        orderStatus: subOrder.order.status,
        status: subOrder.status,
        acceptanceDeadline: subOrder.order.acceptanceDeadline,
        itemsCents: subOrder.itemsCents,
        shippingService: subOrder.shippingService,
        shippingCents: subOrder.shippingCents,
        discountCents: subOrder.discountCents,
        sellerCents: subOrder.sellerCents,
        refundedSellerCents: subOrder.refundedSellerCents,
        shippedAt: subOrder.shippedAt,
        deliveredAt: subOrder.deliveredAt,
        payoutBySplit,
        payoutAvailableAt: payoutBySplit
          ? null
          : payoutAvailableAt({
              chargedAt: subOrder.order.chargedAt,
              deliveredAt: subOrder.deliveredAt,
              payoutDelayDays: subOrder.seller.payoutDelayDays,
            }),
        payout: subOrder.payout
          ? {
              id: subOrder.payout.id,
              status: subOrder.payout.status,
              amountCents: subOrder.payout.amountCents,
              transferredAt: subOrder.payout.transferredAt,
            }
          : null,
        items: subOrder.items.map((item) => ({
          name: item.name,
          quantity: item.quantity,
        })),
      };
    });
  }

  @Post(":subOrderId/accept")
  @HttpCode(200)
  accept(
    @Param("sellerId") sellerId: string,
    @Param("subOrderId") subOrderId: string,
  ) {
    return this.orders.respond(sellerId, subOrderId, "accept");
  }

  @Post(":subOrderId/decline")
  @HttpCode(200)
  decline(
    @Param("sellerId") sellerId: string,
    @Param("subOrderId") subOrderId: string,
  ) {
    return this.orders.respond(sellerId, subOrderId, "decline");
  }

  /** Informa o envio do pacote. */
  @Post(":subOrderId/ship")
  @HttpCode(200)
  ship(
    @Param("sellerId") sellerId: string,
    @Param("subOrderId") subOrderId: string,
  ) {
    return this.orders.ship(sellerId, subOrderId);
  }
}
