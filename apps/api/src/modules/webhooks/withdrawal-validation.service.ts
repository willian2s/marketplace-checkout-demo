import { Injectable, Logger } from "@nestjs/common";
import { add, cents, ZERO } from "@checkout-demo/shared";
import type { IncomingWebhook } from "../../payments/gateway.port";
import { GatewayRegistry } from "../../payments/gateway.registry";
import { PrismaService } from "../../prisma/prisma.service";

export type WithdrawalDecision =
  { status: "APPROVED" } | { status: "REFUSED"; refuseReason: string };

/** Estornos que ainda podem estar chegando ao Asaas (os falhos não contam). */
const OPEN_REFUND_STATUSES = ["pending", "succeeded"];

/**
 * Responde à validação de saque do Asaas, que substitui o token SMS nos
 * estornos Pix pedidos pela API. Aprova só o que esta aplicação pediu: um
 * estorno da cobrança de um pedido nosso, com o valor de um estorno
 * registrado (pedido pela tela de estornos) ou da recusa dos vendedores.
 * Qualquer outro saque (transferência, pagamento de conta) é recusado: a
 * demonstração não faz nenhum.
 */
@Injectable()
export class WithdrawalValidationService {
  private readonly logger = new Logger(WithdrawalValidationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
  ) {}

  async decide(webhook: IncomingWebhook): Promise<WithdrawalDecision> {
    // Lança `InvalidWebhookError` (401) com o token errado.
    const request = this.gateways.asaas().parseWithdrawalValidation(webhook);
    if (request.type !== "pix_refund") {
      return this.refuse(
        `Saque ${request.asaasType} não é feito por esta aplicação`,
      );
    }

    const order = await this.prisma.order.findFirst({
      where: { gateway: "asaas", chargeId: request.chargeId },
      select: {
        id: true,
        subOrders: {
          select: { status: true, platformCents: true, sellerCents: true },
        },
        refunds: {
          where: { status: { in: OPEN_REFUND_STATUSES } },
          select: { amountCents: true },
        },
      },
    });
    if (!order) {
      return this.refuse("Cobrança sem pedido nesta aplicação");
    }

    const declined = order.subOrders.filter(
      (subOrder) =>
        subOrder.status === "declined" || subOrder.status === "expired",
    );
    const expected = [
      ...order.refunds.map((refund) => refund.amountCents),
      add(
        ZERO,
        ...declined.map((subOrder) =>
          cents(subOrder.platformCents + subOrder.sellerCents),
        ),
      ),
    ].filter((amount) => amount > 0);

    if (!expected.includes(request.amount)) {
      return this.refuse("Valor não corresponde a um estorno pedido");
    }
    this.logger.log(`Estorno Pix ${request.id} aprovado (pedido ${order.id})`);
    return { status: "APPROVED" };
  }

  private refuse(refuseReason: string): WithdrawalDecision {
    this.logger.warn(`Validação de saque recusada: ${refuseReason}`);
    return { status: "REFUSED", refuseReason };
  }
}
