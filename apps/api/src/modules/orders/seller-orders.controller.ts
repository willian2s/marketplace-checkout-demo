import { Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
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
  ) {}

  @Get()
  async list(@Param("sellerId") sellerId: string) {
    const subOrders = await this.prisma.subOrder.findMany({
      where: { sellerId },
      orderBy: { order: { createdAt: "desc" } },
      take: 50,
      include: {
        items: true,
        order: { select: { id: true, status: true, acceptanceDeadline: true } },
      },
    });
    return subOrders.map((subOrder) => ({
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
      items: subOrder.items.map((item) => ({
        name: item.name,
        quantity: item.quantity,
      })),
    }));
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
