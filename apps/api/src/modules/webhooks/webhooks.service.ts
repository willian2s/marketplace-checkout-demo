import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { GatewayRegistry } from "../../payments/gateway.registry";
import type { GatewayName, IncomingWebhook } from "../../payments/gateway.port";
import { OrdersService } from "../orders/orders.service";

export type WebhookOutcome = "processed" | "duplicate";

/**
 * Recebe webhooks: verifica a autenticidade antes de qualquer coisa, depois
 * registra o evento e aplica o efeito na mesma transação. O registro tem
 * chave única `(gateway, event_id)`, então o mesmo evento entregue duas
 * vezes (ou ao mesmo tempo) só tem efeito uma vez.
 */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateways: GatewayRegistry,
    private readonly orders: OrdersService,
  ) {}

  async receive(
    gatewayName: GatewayName,
    webhook: IncomingWebhook,
  ): Promise<WebhookOutcome> {
    // Lança `InvalidWebhookError` (401) sem tocar no banco.
    const event = this.gateways.forOrigin(gatewayName).parseWebhook(webhook);

    const outcome = await this.prisma.$transaction(async (tx) => {
      // `ON CONFLICT DO NOTHING`: a repetição não aborta a transação, e uma
      // entrega simultânea espera a primeira terminar.
      const { count } = await tx.webhookEvent.createMany({
        data: [
          {
            gateway: gatewayName,
            eventId: event.id,
            type: event.type,
            occurredAt: event.occurredAt,
          },
        ],
        skipDuplicates: true,
      });
      if (count === 0) return "duplicate" as const;
      await this.orders.applyGatewayEvent(tx, gatewayName, event);
      return "processed" as const;
    });

    // Só tipo e id: nunca o corpo, que pode ter dados do comprador.
    this.logger.log(
      `Webhook ${gatewayName} ${event.type} ${event.id}: ${outcome}`,
    );
    return outcome;
  }
}
