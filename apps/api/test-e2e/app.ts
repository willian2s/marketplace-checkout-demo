import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { fakeCardToken } from "@checkout-demo/shared";
import type { FakeCardScenario } from "@checkout-demo/shared";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { AppModule } from "../src/app.module";
import { ErrorFilter } from "../src/common/error.filter";
import { ENV } from "../src/config/config.module";
import type { Env } from "../src/config/env";
import { PrismaService } from "../src/prisma/prisma.service";

export async function createApp(): Promise<INestApplication> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = moduleRef.createNestApplication({ rawBody: true, logger: false });
  app.useGlobalFilters(new ErrorFilter());
  // Escuta numa porta de verdade: o gateway falso entrega os webhooks por
  // HTTP para a própria API, como um provedor real.
  await app.listen(0, "127.0.0.1");
  const { port } = app.getHttpServer().address() as { port: number };
  app.get<Env>(ENV).FAKE_GATEWAY_WEBHOOK_URL =
    `http://127.0.0.1:${port}/webhooks/fake`;
  return app;
}

/** Limpa pedidos e o estado do gateway falso; mantém catálogo e recebedores do seed. */
export async function resetData(app: INestApplication): Promise<void> {
  const prisma = app.get(PrismaService);
  await prisma.$executeRawUnsafe(
    `TRUNCATE refund_allocations, refunds, order_events, order_items, sub_orders, orders,
      idempotency_keys, webhook_events,
      fake_gateway_charges, fake_gateway_transfers, fake_gateway_idempotency_keys, fake_gateway_events`,
  );
}

export function cardOrder(
  items: { productId: string; quantity: number }[],
  scenario: FakeCardScenario = "approved",
) {
  return {
    items,
    paymentMethod: "credit_card",
    cardToken: fakeCardToken(scenario, randomUUID().slice(0, 8)),
    buyerEmail: "comprador@example.com",
  };
}

export function postOrder(
  app: INestApplication,
  body: object,
  key = `test-${randomUUID()}`,
) {
  return request(app.getHttpServer())
    .post("/orders")
    .set("Idempotency-Key", key)
    .send(body);
}

export function respond(
  app: INestApplication,
  sellerId: string,
  subOrderId: string,
  decision: "accept" | "decline",
) {
  return request(app.getHttpServer()).post(
    `/sellers/${sellerId}/sub-orders/${subOrderId}/${decision}`,
  );
}

export function subOrderOf(
  order: { subOrders: { id: string; sellerId: string }[] },
  sellerId: string,
) {
  const subOrder = order.subOrders.find(
    (candidate) => candidate.sellerId === sellerId,
  );
  if (!subOrder) throw new Error(`Sem subpedido do vendedor ${sellerId}`);
  return subOrder.id;
}

export function postRefund(
  app: INestApplication,
  orderId: string,
  body: object,
  key = `refund-${randomUUID()}`,
) {
  return request(app.getHttpServer())
    .post(`/orders/${orderId}/refunds`)
    .set("Idempotency-Key", key)
    .send(body);
}
