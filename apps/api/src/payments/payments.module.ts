import { Module } from "@nestjs/common";
import { ENV } from "../config/config.module";
import type { Env } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import { GatewayRegistry, PAYMENT_GATEWAYS } from "./gateway.registry";
import { FakeGateway } from "./gateways/fake/fake-gateway";
import { FakeWebhookDispatcher } from "./gateways/fake/fake-webhook-dispatcher";
import { PrismaFakeGatewayStore } from "./gateways/fake/prisma-fake-gateway.store";
import { AsaasGateway } from "./gateways/asaas/asaas-gateway";
import { CardEncryption } from "./gateways/asaas/card-encryption";

const FAKE_GATEWAY_STORE = Symbol("FAKE_GATEWAY_STORE");

/** Comprador de teste do sandbox; o CPF vem do `.env` (`ASAAS_DEMO_BUYER_CPF`). */
const ASAAS_DEMO_BUYER = {
  name: "Comprador da Demonstração",
  email: "comprador@example.com",
  postalCode: "01310100",
  addressNumber: "100",
  phone: "11999999999",
};

@Module({
  providers: [
    {
      provide: FAKE_GATEWAY_STORE,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => new PrismaFakeGatewayStore(prisma),
    },
    {
      provide: PAYMENT_GATEWAYS,
      inject: [FAKE_GATEWAY_STORE, ENV, CardEncryption],
      useFactory: (
        store: PrismaFakeGatewayStore,
        env: Env,
        cards: CardEncryption,
      ) => [
        new FakeGateway(store, {
          webhookSecret: env.FAKE_GATEWAY_WEBHOOK_SECRET,
          captureMode: () => env.FAKE_GATEWAY_CAPTURE,
        }),
        // O Asaas só entra com a chave, o token do webhook e o comprador de
        // teste; sem eles, pedidos do Asaas respondem "gateway não configurado".
        ...(env.ASAAS_API_KEY &&
        env.ASAAS_WEBHOOK_TOKEN &&
        env.ASAAS_DEMO_BUYER_CPF
          ? [
              new AsaasGateway({
                apiKey: env.ASAAS_API_KEY,
                baseUrl: env.ASAAS_API_URL,
                webhookToken: env.ASAAS_WEBHOOK_TOKEN,
                cards,
                buyer: { ...ASAAS_DEMO_BUYER, cpf: env.ASAAS_DEMO_BUYER_CPF },
              }),
            ]
          : []),
      ],
    },
    // Uma chave por subida da API (ver `card-encryption.ts`).
    { provide: CardEncryption, useFactory: () => new CardEncryption() },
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
  exports: [GatewayRegistry, FakeWebhookDispatcher, CardEncryption],
})
export class PaymentsModule {}
