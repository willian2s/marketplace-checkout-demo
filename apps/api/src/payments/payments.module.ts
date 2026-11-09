import { Module } from "@nestjs/common";
import { ENV } from "../config/config.module";
import type { Env } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import { GatewayRegistry, PAYMENT_GATEWAYS } from "./gateway.registry";
import { FakeGateway } from "./gateways/fake/fake-gateway";
import { PrismaFakeGatewayStore } from "./gateways/fake/prisma-fake-gateway.store";

@Module({
  providers: [
    {
      provide: PAYMENT_GATEWAYS,
      inject: [PrismaService, ENV],
      useFactory: (prisma: PrismaService, env: Env) => [
        new FakeGateway(new PrismaFakeGatewayStore(prisma), {
          webhookSecret: env.FAKE_GATEWAY_WEBHOOK_SECRET,
        }),
        // O adaptador da Pagar.me entra na 027-07.
      ],
    },
    GatewayRegistry,
  ],
  exports: [GatewayRegistry],
})
export class PaymentsModule {}
