import { Controller, HttpCode, Param, Post } from "@nestjs/common";
import { NotFoundError } from "../../common/domain-errors";
import { PrismaService } from "../../prisma/prisma.service";
import { GatewayRegistry } from "../../payments/gateway.registry";
import { FakeWebhookDispatcher } from "../../payments/gateways/fake/fake-webhook-dispatcher";
import { OrdersService } from "../orders/orders.service";

/** Recursos que só existem na demonstração com o gateway falso. */
@Controller("demo")
export class DemoController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly webhooks: FakeWebhookDispatcher,
    private readonly orders: OrdersService,
  ) {}

  /**
   * "Banco do comprador" paga o Pix (botão "Simular pagamento"). A API não
   * marca o pedido como pago aqui: a confirmação chega pelo webhook, como num
   * provedor real. A entrega é disparada na hora só para a demonstração não
   * esperar a tarefa periódica.
   */
  @Post("orders/:orderId/pay-pix")
  @HttpCode(200)
  async payPix(@Param("orderId") orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
    });
    if (
      !order?.chargeId ||
      order.gateway !== "fake" ||
      order.paymentMethod !== "pix"
    ) {
      throw new NotFoundError("Pedido Pix não encontrado");
    }
    await this.gateways.fake().simulatePixPayment(order.chargeId);
    await this.webhooks.deliverPending();
    return this.orders.get(orderId);
  }

  /** "Transportadora" confirma a entrega (num sistema real, pelo rastreio). */
  @Post("sub-orders/:subOrderId/deliver")
  @HttpCode(200)
  deliver(@Param("subOrderId") subOrderId: string) {
    return this.orders.markDelivered(subOrderId);
  }
}
