import { Controller, HttpCode, Param, Post } from "@nestjs/common";
import { NotFoundError } from "../../common/domain-errors";
import { PrismaService } from "../../prisma/prisma.service";
import { GatewayRegistry } from "../../payments/gateway.registry";
import { OrdersService } from "../orders/orders.service";

/**
 * Recursos que só existem na demonstração com o gateway falso. A
 * confirmação passa a chegar por webhook na 027-03; por enquanto, o domínio
 * é avisado direto.
 */
@Controller("demo")
export class DemoController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly orders: OrdersService,
  ) {}

  /** "Banco do comprador" paga o Pix (botão "Simular pagamento"). */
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
    const charge = await this.gateways
      .fake()
      .simulatePixPayment(order.chargeId);
    if (charge.status === "paid") await this.orders.handleChargePaid(charge.id);
    else
      await this.orders.handleChargeFailed(
        charge.id,
        charge.failureReason ?? "pix_failed",
      );
    return this.orders.get(orderId);
  }
}
