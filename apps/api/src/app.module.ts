import { Module } from "@nestjs/common";
import { ConfigModule } from "./config/config.module";
import { HealthController } from "./health/health.controller";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { PaymentsModule } from "./payments/payments.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [ConfigModule, PrismaModule, PaymentsModule, CatalogModule],
  controllers: [HealthController],
})
export class AppModule {}
