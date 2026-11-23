import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { FakeWebhookDispatcher } from "../../payments/gateways/fake/fake-webhook-dispatcher";
import { OrdersService } from "../orders/orders.service";
import { RefundsService } from "../payments/refunds.service";
import { PayoutsService } from "../payouts/payouts.service";

export interface JobsResult {
  deliveredWebhooks: number;
  expiredSubOrders: number;
  completedRefunds: number;
  sentPayouts: number;
}

@Injectable()
export class JobsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(JobsService.name);

  constructor(
    private readonly orders: OrdersService,
    private readonly refunds: RefundsService,
    private readonly payouts: PayoutsService,
    private readonly webhooks: FakeWebhookDispatcher,
  ) {}

  /**
   * Entrega os webhooks pendentes do gateway falso, cancela aceites
   * vencidos, liquida o que ficou pendente, conclui estornos parados e
   * envia repasses que ficaram sem resposta do gateway.
   * Tudo idempotente: pode rodar em paralelo e quantas vezes for preciso.
   */
  async run(): Promise<JobsResult> {
    const { delivered } = await this.webhooks.deliverPending();
    const expiredSubOrders = await this.orders.expireOverdue();
    const completedRefunds = await this.refunds.retryPending();
    const sentPayouts = await this.payouts.retryPending();
    return {
      deliveredWebhooks: delivered,
      expiredSubOrders,
      completedRefunds,
      sentPayouts,
    };
  }

  /** Também roda quando a API acorda, para não depender só do agendamento. */
  onApplicationBootstrap(): void {
    this.run().catch((error: Error) => {
      this.logger.warn(
        `Tarefas na subida falharam: ${error.name}: ${error.message}`,
      );
    });
  }
}
