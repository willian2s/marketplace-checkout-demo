import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ENV } from "../src/config/config.module";
import type { Env } from "../src/config/env";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  cardOrder,
  createApp,
  postOrder,
  postRefund,
  resetData,
  respond,
  setFreeShipping,
  subOrderOf,
  TEST_ZIP_CODE,
} from "./app";

const AURORA = "seller-aurora"; // comissão 12%: plataforma 1.079, vendedor 7.911
const IPE = "seller-ipe"; // comissão 15%: plataforma 974, vendedor 5.516

const TWO_SELLERS = [
  { productId: "prod-camiseta", quantity: 1 },
  { productId: "prod-caneca", quantity: 1 },
];

/**
 * O caminho do provedor sem captura adiada e com split nativo (Asaas), com o
 * gateway falso no modo `immediate`: o cartão é cobrado na hora com o split
 * de todos os vendedores, a recusa vira estorno da parte do vendedor e o
 * repasse é o próprio split.
 */
describe("cobrança imediata com split nativo (E2E, gateway falso no modo do Asaas)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let env: Env;

  beforeAll(async () => {
    app = await createApp();
    await setFreeShipping(app, "all");
    prisma = app.get(PrismaService);
    env = app.get<Env>(ENV);
    env.FAKE_GATEWAY_CAPTURE = "immediate";
  });

  afterAll(async () => {
    env.FAKE_GATEWAY_CAPTURE = "deferred";
    await app.close();
  });

  beforeEach(async () => {
    await resetData(app);
  });

  async function chargeOf(orderId: string) {
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
    });
    return prisma.fakeGatewayCharge.findUniqueOrThrow({
      where: { id: order.chargeId! },
    });
  }

  it("cobra o cartão na hora, já com o split de cada vendedor", async () => {
    const response = await postOrder(app, cardOrder(TWO_SELLERS)).expect(201);
    expect(response.body).toMatchObject({
      status: "paid",
      capturedCents: 15_480,
    });
    expect(
      response.body.subOrders.map(
        (subOrder: { status: string }) => subOrder.status,
      ),
    ).toEqual(["awaiting_acceptance", "awaiting_acceptance"]);
    expect(
      response.body.events.map((event: { type: string }) => event.type),
    ).toContain("payment.paid");

    const charge = await chargeOf(response.body.id);
    expect(charge).toMatchObject({ status: "paid", capturedCents: 15_480 });
    expect(charge.split).toEqual([
      expect.objectContaining({
        recipientId: "rp_fake_platform",
        amount: 2_053,
      }),
      expect.objectContaining({ amount: 7_911 }),
      expect.objectContaining({ amount: 5_516 }),
    ]);
  });

  it("recusa de um vendedor estorna o subpedido dele, tirando a parte dele do split", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    const last = await respond(
      app,
      IPE,
      subOrderOf(order, IPE),
      "decline",
    ).expect(200);

    expect(last.body).toMatchObject({
      status: "partially_refunded",
      refundedCents: 6_490,
    });
    expect((await chargeOf(order.id)).refundedCents).toBe(6_490);
    const refund = last.body.events.find(
      (event: { type: string }) => event.type === "payment.refunded",
    );
    expect(refund.data).toMatchObject({
      amount: 6_490,
      reason: "rejected_by_seller",
    });
  });

  it("ninguém aceita: estorno total e o cupom volta", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "decline").expect(
      200,
    );
    const last = await respond(
      app,
      IPE,
      subOrderOf(order, IPE),
      "decline",
    ).expect(200);
    expect(last.body).toMatchObject({
      status: "refunded",
      refundedCents: 15_480,
    });
  });

  it("recusa do emissor: pagamento recusado, sem cobrança", async () => {
    const response = await postOrder(
      app,
      cardOrder(TWO_SELLERS, "declined"),
    ).expect(201);
    expect(response.body).toMatchObject({
      status: "payment_failed",
      failureReason: "declined_by_issuer",
    });
  });

  it("repetir o pedido com a mesma chave não cobra de novo", async () => {
    const key = `test-${randomUUID()}`;
    const first = (await postOrder(app, cardOrder(TWO_SELLERS), key)).body;
    const second = (await postOrder(app, cardOrder(TWO_SELLERS), key)).body;
    expect(second.id).toBe(first.id);
    expect(await prisma.fakeGatewayCharge.count()).toBe(1);
  });

  it("o vendedor recebe pelo split: não há repasse a pedir", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    const last = await respond(
      app,
      IPE,
      subOrderOf(order, IPE),
      "accept",
    ).expect(200);
    expect(last.body.status).toBe("settled");
    expect(last.body.subOrders[0]).toMatchObject({
      payoutBySplit: true,
      payoutAvailableAt: null,
    });

    const payout = await request(app.getHttpServer())
      .post(`/sub-orders/${subOrderOf(order, AURORA)}/payout`)
      .set("Idempotency-Key", `payout-${randomUUID()}`)
      .expect(409);
    expect(payout.body.code).toBe("payout_by_split");
  });

  it("estorno pedido depois tira a parte do vendedor do split dele", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    await respond(app, IPE, subOrderOf(order, IPE), "accept").expect(200);

    const refund = await postRefund(app, order.id, {
      subOrderId: subOrderOf(order, AURORA),
    }).expect(201);
    expect(refund.body.refund).toMatchObject({
      status: "succeeded",
      amountCents: 8_990,
    });
    expect(refund.body.order).toMatchObject({
      status: "partially_refunded",
      refundedCents: 8_990,
    });
  });

  it("Pix com split nativo: o split vai completo na criação", async () => {
    const order = (
      await postOrder(app, {
        items: TWO_SELLERS,
        paymentMethod: "pix",
        buyerEmail: "comprador@example.com",
        shipping: { zipCode: TEST_ZIP_CODE },
      })
    ).body;
    const charge = await chargeOf(order.id);
    expect(charge.split).toEqual([
      expect.objectContaining({
        recipientId: "rp_fake_platform",
        amount: 2_053,
      }),
      expect.objectContaining({ amount: 7_911 }),
      expect.objectContaining({ amount: 5_516 }),
    ]);

    await request(app.getHttpServer())
      .post(`/demo/orders/${order.id}/pay-pix`)
      .expect(200);
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    const last = await respond(
      app,
      IPE,
      subOrderOf(order, IPE),
      "decline",
    ).expect(200);
    expect(last.body).toMatchObject({
      status: "partially_refunded",
      refundedCents: 6_490,
    });
  });
});
