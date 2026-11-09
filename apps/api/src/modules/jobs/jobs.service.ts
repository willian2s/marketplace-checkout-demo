import { Injectable, Logger, OnApplicationBootstrap } from "@nestjs/common";
import { OrdersService } from "../orders/orders.service";

@Injectable()
export class JobsService implements OnApplicationBootstrap {
  private readonly logger = new Logger(JobsService.name);

  constructor(private readonly orders: OrdersService) {}

  /** Cancela aceites vencidos e liquida o que ficou pendente. Idempotente. */
  async run(): Promise<{ expiredSubOrders: number }> {
    const expiredSubOrders = await this.orders.expireOverdue();
    return { expiredSubOrders };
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
