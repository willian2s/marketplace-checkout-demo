import { Module } from "@nestjs/common";
import { PaymentsModule } from "../../payments/payments.module";
import { CatalogController } from "./catalog.controller";
import { CheckoutConfigController } from "./checkout-config.controller";

@Module({
  imports: [PaymentsModule],
  controllers: [CatalogController, CheckoutConfigController],
})
export class CatalogModule {}
