import { Module } from "@nestjs/common";
import { PaymentsModule } from "../../payments/payments.module";
import { DemoModule } from "../demo/demo.module";
import { OrdersModule } from "../orders/orders.module";
import { RefundsModule } from "../payments/refunds.module";
import { PayoutsModule } from "../payouts/payouts.module";
import { JobsController } from "./jobs.controller";
import { JobsService } from "./jobs.service";

@Module({
  imports: [
    OrdersModule,
    RefundsModule,
    PayoutsModule,
    PaymentsModule,
    DemoModule,
  ],
  controllers: [JobsController],
  providers: [JobsService],
})
export class JobsModule {}
