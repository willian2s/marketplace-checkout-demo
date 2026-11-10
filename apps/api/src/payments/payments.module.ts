import { Module } from "@nestjs/common";
import { ENV } from "../config/config.module";
import type { Env } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import { GatewayRegistry, PAYMENT_GATEWAYS } from "./gateway.registry";
import { FakeGateway } from "./gateways/fake/fake-gateway";
import { FakeWebhookDispatcher } from "./gateways/fake/fake-webhook-dispatcher";
import { PrismaFakeGatewayStore } from "./gateways/fake/prisma-fake-gateway.store";

const FAKE_GATEWAY_STORE = Symbol("FAKE_GATEWAY_STORE");

@Module({
  providers: [
    {
      provide: FAKE_GATEWAY_STORE,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => new PrismaFakeGatewayStore(prisma),
    },
    {
      provide: PAYMENT_GATEWAYS,
      inject: [FAKE_GATEWAY_STORE, ENV],
      useFactory: (store: PrismaFakeGatewayStore, env: Env) => [
        new FakeGateway(store, {
          webhookSecret: env.FAKE_GATEWAY_WEBHOOK_SECRET,
        }),
        // O adaptador da Pagar.me entra na 027-07.
      ],
    },
    {
      provide: FakeWebhookDispatcher,
      inject: [FAKE_GATEWAY_STORE, ENV],
      useFactory: (store: PrismaFakeGatewayStore, env: Env) =>
        new FakeWebhookDispatcher(store, {
          webhookSecret: env.FAKE_GATEWAY_WEBHOOK_SECRET,
          url: () =>
            env.FAKE_GATEWAY_WEBHOOK_URL ??
            `http://127.0.0.1:${env.PORT}/webhooks/fake`,
        }),
    },
    GatewayRegistry,
  ],
  exports: [GatewayRegistry, FakeWebhookDispatcher],
})
export class PaymentsModule {}
