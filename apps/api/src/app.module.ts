import {
  type MiddlewareConsumer,
  Module,
  type NestModule,
} from "@nestjs/common";
import { RateLimitMiddleware } from "./common/rate-limit";
import { ConfigModule } from "./config/config.module";
import { HealthController } from "./health/health.controller";
import { CartModule } from "./modules/cart/cart.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { DemoModule } from "./modules/demo/demo.module";
import { JobsModule } from "./modules/jobs/jobs.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { PayoutsModule } from "./modules/payouts/payouts.module";
import { RefundsModule } from "./modules/payments/refunds.module";
import { WebhooksModule } from "./modules/webhooks/webhooks.module";
import { PaymentsModule } from "./payments/payments.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    PaymentsModule,
    CartModule,
    CatalogModule,
    OrdersModule,
    RefundsModule,
    PayoutsModule,
    WebhooksModule,
    JobsModule,
    DemoModule,
  ],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RateLimitMiddleware).forRoutes("*path");
  }
}
