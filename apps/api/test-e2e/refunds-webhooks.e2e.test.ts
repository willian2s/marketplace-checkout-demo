import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ENV } from "../src/config/config.module";
import type { Env } from "../src/config/env";
import {
  FAKE_SIGNATURE_HEADER,
  signWebhook,
} from "../src/payments/gateways/fake/webhook-signature";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  cardOrder,
  createApp,
  postOrder,
  postRefund,
  resetData,
  setFreeShipping,
  TEST_ZIP_CODE,
  respond,
  subOrderOf,
} from "./app";

const AURORA = "seller-aurora"; // comissão 12%
const IPE = "seller-ipe"; // comissão 15%

// Camiseta (R$ 89,90) da Aurora + caneca (R$ 64,90) da Casa Ipê.
const TWO_SELLERS = [
  { productId: "prod-camiseta", quantity: 1 },
  { productId: "prod-caneca", quantity: 1 },
];

describe("estornos e webhooks idempotentes (E2E)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let env: Env;

  beforeAll(async () => {
    app = await createApp();
    await setFreeShipping(app, "all");
    prisma = app.get(PrismaService);
    env = app.get<Env>(ENV);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetData(app);
  });

  /** Pedido no cartão com os dois vendedores aceitos: R$ 154,80 capturados. */
  async function capturedOrder() {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    await respond(app, IPE, subOrderOf(order, IPE), "accept").expect(200);
    return order as {
      id: string;
      subOrders: { id: string; sellerId: string }[];
    };
  }

  function pixOrder() {
    return postOrder(app, {
      items: TWO_SELLERS,
      paymentMethod: "pix",
      buyerEmail: "comprador@example.com",
      shipping: { zipCode: TEST_ZIP_CODE },
    });
  }

  function payPix(orderId: string) {
    return request(app.getHttpServer())
      .post(`/demo/orders/${orderId}/pay-pix`)
      .expect(200);
  }

  async function fakeChargeOf(orderId: string) {
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
    });
    return prisma.fakeGatewayCharge.findUniqueOrThrow({
      where: { id: order.chargeId! },
    });
  }

  /** Corpo assinado com o segredo dos testes, como o gateway falso enviaria. */
  function sendWebhook(payload: object, signature?: string) {
    const body = JSON.stringify(payload);
    const header =
      signature ??
      signWebhook(
        env.FAKE_GATEWAY_WEBHOOK_SECRET,
        body,
        Math.floor(Date.now() / 1000),
      );
    return request(app.getHttpServer())
      .post("/webhooks/fake")
      .set("content-type", "application/json")
      .set(FAKE_SIGNATURE_HEADER, header)
      .send(body);
  }

  describe("estornos", () => {
    it("estorno parcial e depois total, com o split proporcional", async () => {
      const order = await capturedOrder();

      const partial = await postRefund(app, order.id, {
        subOrderId: subOrderOf(order, AURORA),
        amountCents: 1_000,
      }).expect(201);
      expect(partial.body.refund).toMatchObject({
        status: "succeeded",
        amountCents: 1_000,
        allocations: [
          { amountCents: 1_000, platformCents: 120, sellerCents: 880 },
        ],
      });
      expect(partial.body.order).toMatchObject({
        status: "partially_refunded",
        refundedCents: 1_000,
      });

      const total = await postRefund(app, order.id, {}).expect(201);
      expect(total.body.refund.amountCents).toBe(14_480);
      expect(total.body.refund.allocations).toEqual(
        expect.arrayContaining([
          {
            subOrderId: subOrderOf(order, AURORA),
            amountCents: 7_990,
            platformCents: 959,
            sellerCents: 7_031,
          },
          {
            subOrderId: subOrderOf(order, IPE),
            amountCents: 6_490,
            platformCents: 974,
            sellerCents: 5_516,
          },
        ]),
      );
      expect(total.body.order).toMatchObject({
        status: "refunded",
        refundedCents: 15_480,
      });
      expect(
        total.body.order.subOrders.map(
          (subOrder: { refundedCents: number }) => subOrder.refundedCents,
        ),
      ).toEqual(expect.arrayContaining([8_990, 6_490]));

      const charge = await fakeChargeOf(order.id);
      expect(charge).toMatchObject({
        status: "refunded",
        refundedCents: 15_480,
      });
    });

    it("estorno repetido com a mesma chave não estorna duas vezes", async () => {
      const order = await capturedOrder();
      const body = { subOrderId: subOrderOf(order, IPE), amountCents: 2_000 };

      const first = await postRefund(
        app,
        order.id,
        body,
        "estorno-1234",
      ).expect(201);
      const again = await postRefund(
        app,
        order.id,
        body,
        "estorno-1234",
      ).expect(201);
      expect(again.body.refund.id).toBe(first.body.refund.id);
      expect(again.body.order.refundedCents).toBe(2_000);
      expect((await fakeChargeOf(order.id)).refundedCents).toBe(2_000);
    });

    it("mesma chave ao mesmo tempo: um único estorno", async () => {
      const order = await capturedOrder();
      const body = { subOrderId: subOrderOf(order, AURORA), amountCents: 500 };

      const responses = await Promise.all(
        [1, 2, 3].map(() =>
          postRefund(app, order.id, body, "estorno-simultaneo"),
        ),
      );
      expect(responses.map((response) => response.status)).toEqual([
        201, 201, 201,
      ]);
      expect(new Set(responses.map((r) => r.body.refund.id)).size).toBe(1);
      expect(await prisma.refund.count()).toBe(1);
      expect((await fakeChargeOf(order.id)).refundedCents).toBe(500);
    });

    it("mesma chave com outros dados é recusada", async () => {
      const order = await capturedOrder();
      const subOrderId = subOrderOf(order, AURORA);
      await postRefund(
        app,
        order.id,
        { subOrderId, amountCents: 100 },
        "estorno-reuso",
      ).expect(201);
      await postRefund(
        app,
        order.id,
        { subOrderId, amountCents: 200 },
        "estorno-reuso",
      ).expect(422);
    });

    it("estorno acima do capturado é recusado, sem efeito", async () => {
      const order = await capturedOrder();
      await postRefund(app, order.id, {
        subOrderId: subOrderOf(order, AURORA),
        amountCents: 8_991,
      }).expect(409);

      await postRefund(app, order.id, {}).expect(201);
      await postRefund(app, order.id, {}).expect(409);
      expect((await fakeChargeOf(order.id)).refundedCents).toBe(15_480);
    });

    it("dois estornos ao mesmo tempo não passam do saldo", async () => {
      const order = await capturedOrder();
      const subOrderId = subOrderOf(order, AURORA);

      const responses = await Promise.all(
        [1, 2].map(() =>
          postRefund(app, order.id, { subOrderId, amountCents: 6_000 }),
        ),
      );
      expect(responses.map((response) => response.status).sort()).toEqual([
        201, 409,
      ]);
      expect((await fakeChargeOf(order.id)).refundedCents).toBe(6_000);
    });

    it("só estorna subpedido aceito de pedido capturado", async () => {
      const authorized = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
      await postRefund(app, authorized.id, {}).expect(409);

      const partial = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
      await respond(app, AURORA, subOrderOf(partial, AURORA), "accept");
      await respond(app, IPE, subOrderOf(partial, IPE), "decline");
      await postRefund(app, partial.id, {
        subOrderId: subOrderOf(partial, IPE),
      }).expect(409);
      await postRefund(app, partial.id, {
        subOrderId: subOrderOf(partial, AURORA),
      }).expect(201);
    });

    it("Pix com uma recusa já estornada: o estorno total leva só o resto", async () => {
      const order = (await pixOrder()).body;
      await payPix(order.id);
      await respond(app, AURORA, subOrderOf(order, AURORA), "accept");
      await respond(app, IPE, subOrderOf(order, IPE), "decline");

      const refund = await postRefund(app, order.id, {}).expect(201);
      expect(refund.body.refund.amountCents).toBe(8_990);
      expect(refund.body.order).toMatchObject({
        status: "refunded",
        refundedCents: 15_480,
      });
    });

    it("exige Idempotency-Key e valor só com subpedido", async () => {
      const order = await capturedOrder();
      await request(app.getHttpServer())
        .post(`/orders/${order.id}/refunds`)
        .send({})
        .expect(400);
      await postRefund(app, order.id, { amountCents: 100 }).expect(400);
      await postRefund(app, "nao-existe", {}).expect(404);
    });
  });

  describe("webhooks", () => {
    it("Pix pago chega por webhook e o evento fica registrado", async () => {
      const order = (await pixOrder()).body;
      const paid = await payPix(order.id);

      expect(paid.body.status).toBe("paid");
      const received = await prisma.webhookEvent.findMany();
      expect(received.map((event) => event.type)).toEqual(["charge.paid"]);
      expect(
        await prisma.fakeGatewayEvent.count({ where: { deliveredAt: null } }),
      ).toBe(0);
    });

    it("webhook duplicado responde 200 e é ignorado", async () => {
      const order = (await pixOrder()).body;
      await payPix(order.id);
      const delivered = await prisma.fakeGatewayEvent.findFirstOrThrow({
        where: { type: "charge.paid" },
      });

      const again = await sendWebhook(delivered.payload as object).expect(200);
      expect(again.body).toEqual({ received: true, outcome: "duplicate" });

      const events = await prisma.orderEvent.findMany({
        where: { orderId: order.id, type: "payment.paid" },
      });
      expect(events).toHaveLength(1);

      // Linha do tempo do pedido: o que chegou e o que foi ignorado.
      const timeline = await prisma.orderEvent.findMany({
        where: { orderId: order.id, type: { startsWith: "webhook." } },
        orderBy: { createdAt: "asc" },
      });
      expect(
        timeline.map((event) => [
          event.type,
          (event.data as { eventId: string }).eventId,
        ]),
      ).toEqual([
        ["webhook.processed", delivered.id],
        ["webhook.duplicate", delivered.id],
      ]);
    });

    it("o mesmo evento entregue ao mesmo tempo só tem efeito uma vez", async () => {
      const order = (await pixOrder()).body;
      const chargeId = (
        await prisma.order.findUniqueOrThrow({
          where: { id: order.id },
        })
      ).chargeId!;
      const payload = {
        id: "evt_simultaneo",
        type: "charge.paid",
        occurred_at: new Date().toISOString(),
        data: { charge_id: chargeId, amount: 15_480 },
      };

      const responses = await Promise.all(
        [1, 2, 3].map(() => sendWebhook(payload)),
      );
      expect(responses.map((response) => response.status)).toEqual([
        200, 200, 200,
      ]);
      expect(responses.map((response) => response.body.outcome).sort()).toEqual(
        ["duplicate", "duplicate", "processed"],
      );
      expect(
        await prisma.orderEvent.count({
          where: { orderId: order.id, type: "payment.paid" },
        }),
      ).toBe(1);
    });

    it("assinatura inválida é recusada antes de qualquer efeito", async () => {
      const order = (await pixOrder()).body;
      const chargeId = (
        await prisma.order.findUniqueOrThrow({
          where: { id: order.id },
        })
      ).chargeId!;
      const payload = {
        id: "evt_forjado",
        type: "charge.paid",
        occurred_at: new Date().toISOString(),
        data: { charge_id: chargeId, amount: 15_480 },
      };

      await sendWebhook(
        payload,
        `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`,
      ).expect(401);
      await request(app.getHttpServer())
        .post("/webhooks/fake")
        .set("content-type", "application/json")
        .send(payload)
        .expect(401);

      expect(await prisma.webhookEvent.count()).toBe(0);
      const current = await request(app.getHttpServer())
        .get(`/orders/${order.id}`)
        .expect(200);
      expect(current.body.status).toBe("pending_payment");
    });

    it("evento atrasado não faz o pedido voltar de estado", async () => {
      const order = (await pixOrder()).body;
      await payPix(order.id);
      const chargeId = (
        await prisma.order.findUniqueOrThrow({
          where: { id: order.id },
        })
      ).chargeId!;

      const late = await sendWebhook({
        id: "evt_atrasado",
        type: "charge.payment_failed",
        occurred_at: new Date(Date.now() - 60_000).toISOString(),
        data: { charge_id: chargeId, reason: "pix_expired" },
      }).expect(200);
      expect(late.body.outcome).toBe("processed");

      const current = await request(app.getHttpServer())
        .get(`/orders/${order.id}`)
        .expect(200);
      expect(current.body.status).toBe("paid");
    });

    it("API fora na hora do pagamento: a tarefa entrega depois", async () => {
      const order = (await pixOrder()).body;
      const url = env.FAKE_GATEWAY_WEBHOOK_URL;
      env.FAKE_GATEWAY_WEBHOOK_URL = "http://127.0.0.1:9/webhooks/fake";
      try {
        const paid = await payPix(order.id);
        expect(paid.body.status).toBe("pending_payment");
      } finally {
        env.FAKE_GATEWAY_WEBHOOK_URL = url;
      }

      const jobs = await request(app.getHttpServer())
        .post("/internal/jobs/run")
        .set("x-jobs-secret", env.JOBS_SECRET)
        .expect(200);
      expect(jobs.body.deliveredWebhooks).toBe(1);
      const current = await request(app.getHttpServer())
        .get(`/orders/${order.id}`)
        .expect(200);
      expect(current.body.status).toBe("paid");
    });

    it("gateway desconhecido ou sem chaves responde 404", async () => {
      for (const gateway of ["nao-existe", "asaas"]) {
        await request(app.getHttpServer())
          .post(`/webhooks/${gateway}`)
          .set("content-type", "application/json")
          .send({})
          .expect(404);
      }
    });
  });
});
