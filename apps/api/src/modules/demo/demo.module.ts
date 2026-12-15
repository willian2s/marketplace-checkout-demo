import { Module } from "@nestjs/common";
import { PaymentsModule } from "../../payments/payments.module";
import { OrdersModule } from "../orders/orders.module";
import { DemoCleanupService } from "./demo-cleanup.service";
import { DemoController } from "./demo.controller";

@Module({
  imports: [PaymentsModule, OrdersModule],
  controllers: [DemoController],
  providers: [DemoCleanupService],
  exports: [DemoCleanupService],
})
export class DemoModule {}
