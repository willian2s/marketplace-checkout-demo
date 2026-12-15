import { Inject, Injectable, Logger } from "@nestjs/common";
import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";
import { PrismaService } from "../../prisma/prisma.service";
import { applyDemoCatalog } from "./demo-catalog";

/**
 * Tabelas que a demonstração pública acumula: pedidos e tudo o que deriva
 * deles, e o estado do gateway falso. Catálogo, cupons e recebedores ficam.
 */
const DEMO_TABLES = [
  "payouts",
  "early_transfer_outcomes",
  "coupon_redemptions",
  "refund_allocations",
  "refunds",
  "order_events",
  "order_items",
  "sub_orders",
  "orders",
  "idempotency_keys",
  "webhook_events",
  "shipping_quotes",
  "fake_gateway_charges",
  "fake_gateway_transfers",
  "fake_gateway_idempotency_keys",
  "fake_gateway_events",
];

/**
 * Limpeza diária da demonstração pública: apaga pedidos e o estado do
 * gateway falso, zera o uso dos cupons e reaplica o catálogo (preços e
 * configurações alteradas voltam ao original). Só roda com
 * `DEMO_CLEANUP_ENABLED=true` e só com o gateway falso, para nunca apagar
 * pedidos de um provedor real.
 */
@Injectable()
export class DemoCleanupService {
  private readonly logger = new Logger(DemoCleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  get enabled(): boolean {
    return this.env.DEMO_CLEANUP_ENABLED && this.env.PAYMENT_GATEWAY === "fake";
  }

  async run(): Promise<{ deletedOrders: number }> {
    const deletedOrders = await this.prisma.order.count();
    await this.prisma.$transaction([
      this.prisma.$executeRawUnsafe(
        `TRUNCATE ${DEMO_TABLES.join(", ")} RESTART IDENTITY`,
      ),
      this.prisma.coupon.updateMany({ data: { usedCount: 0 } }),
    ]);
    await applyDemoCatalog(this.prisma, this.env.FAKE_PLATFORM_RECIPIENT_ID);
    this.logger.log(`Demonstração limpa: ${deletedOrders} pedidos apagados`);
    return { deletedOrders };
  }
}
