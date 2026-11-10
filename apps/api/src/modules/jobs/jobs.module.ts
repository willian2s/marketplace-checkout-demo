import { Module } from "@nestjs/common";
import { PaymentsModule } from "../../payments/payments.module";
import { OrdersModule } from "../orders/orders.module";
import { RefundsModule } from "../payments/refunds.module";
import { JobsController } from "./jobs.controller";
import { JobsService } from "./jobs.service";

@Module({
  imports: [OrdersModule, RefundsModule, PaymentsModule],
  controllers: [JobsController],
  providers: [JobsService],
})
export class JobsModule {}
