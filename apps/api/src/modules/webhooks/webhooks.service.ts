import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { GatewayRegistry } from "../../payments/gateway.registry";
import type { Prisma } from "../../generated/prisma/client";
import type {
  GatewayEvent,
  GatewayName,
  IncomingWebhook,
} from "../../payments/gateway.port";
import { recordEvent } from "../orders/order-db";
import { OrdersService } from "../orders/orders.service";

export type WebhookOutcome = "processed" | "duplicate" | "ignored";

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
    if (!event) {
      // Autêntico, mas de um tipo que o domínio não usa: 200 sem gravar nada,
      // para o provedor não reenviar.
      this.logger.log(`Webhook ${gatewayName} ignorado (tipo não usado)`);
      return "ignored";
    }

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
      const outcome = count === 0 ? "duplicate" : "processed";
      if (outcome === "processed") {
        await this.orders.applyGatewayEvent(tx, gatewayName, event);
      }
      // Na linha do tempo do pedido: o que chegou e o que foi ignorado.
      const orderId = await orderIdOf(tx, gatewayName, event);
      if (orderId) {
        await recordEvent(
          tx,
          orderId,
          outcome === "processed" ? "webhook.processed" : "webhook.duplicate",
          { eventId: event.id, eventType: event.type },
        );
      }
      return outcome;
    });

    // Só tipo e id: nunca o corpo, que pode ter dados do comprador.
    this.logger.log(
      `Webhook ${gatewayName} ${event.type} ${event.id}: ${outcome}`,
    );
    return outcome;
  }
}

/** Pedido a que o evento se refere (pela cobrança ou pela transferência). */
async function orderIdOf(
  tx: Prisma.TransactionClient,
  gateway: GatewayName,
  event: GatewayEvent,
): Promise<string | null> {
  if ("chargeId" in event) {
    const order = await tx.order.findFirst({
      where: { gateway, chargeId: event.chargeId },
      select: { id: true },
    });
    return order?.id ?? null;
  }
  const payout = await tx.payout.findUnique({
    where: { gateway_transferId: { gateway, transferId: event.transferId } },
    select: { orderId: true },
  });
  return payout?.orderId ?? null;
}
