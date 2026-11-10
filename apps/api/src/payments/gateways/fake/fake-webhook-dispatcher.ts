import { Logger } from "@nestjs/common";
import type { FakeGatewayStore } from "./fake-gateway.store";
import { FAKE_SIGNATURE_HEADER, signWebhook } from "./webhook-signature";

export interface FakeWebhookDispatcherOptions {
  webhookSecret: string;
  /** Lida a cada entrega, para a URL poder mudar sem recriar o dispatcher (testes). */
  url: () => string;
  now?: () => Date;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface DeliveryResult {
  delivered: number;
  failed: number;
}

/**
 * Entrega os eventos do gateway falso por HTTP, assinados, como um provedor
 * real faria: pelo menos uma vez, na ordem em que aconteceram. Para na
 * primeira falha e tenta de novo na próxima rodada (tarefa periódica). Duas
 * rodadas ao mesmo tempo podem entregar o mesmo evento duas vezes; quem
 * recebe deduplica pelo id do evento.
 */
export class FakeWebhookDispatcher {
  private readonly logger = new Logger(FakeWebhookDispatcher.name);
  private readonly now: () => Date;
  private readonly fetch: typeof fetch;

  constructor(
    private readonly store: FakeGatewayStore,
    private readonly options: FakeWebhookDispatcherOptions,
  ) {
    this.now = options.now ?? (() => new Date());
    this.fetch = options.fetch ?? fetch;
  }

  async deliverPending(limit = 50): Promise<DeliveryResult> {
    const events = await this.store.pendingEvents(limit);
    let delivered = 0;
    for (const event of events) {
      const body = JSON.stringify(event.payload);
      const timestamp = Math.floor(this.now().getTime() / 1000);
      let ok = false;
      try {
        const response = await this.fetch(this.options.url(), {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [FAKE_SIGNATURE_HEADER]: signWebhook(
              this.options.webhookSecret,
              body,
              timestamp,
            ),
          },
          body,
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 5_000),
        });
        ok = response.ok;
        if (!ok) {
          this.logger.warn(
            `Webhook ${event.type} ${event.id} recusado: HTTP ${response.status}`,
          );
        }
      } catch (error) {
        const err = error as Error;
        this.logger.warn(
          `Webhook ${event.type} ${event.id} não entregue: ${err.name}: ${err.message}`,
        );
      }
      if (!ok) return { delivered, failed: events.length - delivered };
      await this.store.markDelivered(event.id, this.now());
      delivered++;
    }
    return { delivered, failed: 0 };
  }
}
