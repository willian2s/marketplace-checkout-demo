import { Module } from "@nestjs/common";
import { PaymentsModule } from "../../payments/payments.module";
import { OrdersModule } from "../orders/orders.module";
import { WebhooksController } from "./webhooks.controller";
import { WebhooksService } from "./webhooks.service";
import { WithdrawalValidationService } from "./withdrawal-validation.service";

@Module({
  imports: [PaymentsModule, OrdersModule],
  controllers: [WebhooksController],
  providers: [WebhooksService, WithdrawalValidationService],
})
export class WebhooksModule {}
