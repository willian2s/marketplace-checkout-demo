import { Module } from "@nestjs/common";
import { PaymentsModule } from "../../payments/payments.module";
import { OrdersModule } from "../orders/orders.module";
import { DemoController } from "./demo.controller";

@Module({
  imports: [PaymentsModule, OrdersModule],
  controllers: [DemoController],
})
export class DemoModule {}
