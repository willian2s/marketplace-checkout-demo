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

describe("pedidos com split e captura após aceite (E2E)", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createApp();
    await setFreeShipping(app, "all");
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetData(app);
  });

  async function fakeCharge(chargeId: string) {
    return prisma.fakeGatewayCharge.findUniqueOrThrow({
      where: { id: chargeId },
    });
  }

  async function chargeIdOf(orderId: string) {
    const order = await prisma.order.findUniqueOrThrow({
      where: { id: orderId },
    });
    return order.chargeId!;
  }

  it("cria o pedido com um subpedido por vendedor e reserva o valor sem capturar", async () => {
    const response = await postOrder(app, cardOrder(TWO_SELLERS));

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      status: "authorized",
      totalCents: 15_480,
      capturedCents: 0,
    });
    expect(response.body.subOrders).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sellerId: AURORA,
          status: "awaiting_acceptance",
          platformCents: 1_079,
          sellerCents: 7_911,
        }),
        expect.objectContaining({
          sellerId: IPE,
          status: "awaiting_acceptance",
          platformCents: 974,
          sellerCents: 5_516,
        }),
      ]),
    );
    const charge = await fakeCharge(await chargeIdOf(response.body.id));
    expect(charge).toMatchObject({
      status: "authorized",
      amountCents: 15_480,
      capturedCents: 0,
    });
  });

  it("os dois vendedores aceitam: captura o total com o split", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;

    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    const last = await respond(
      app,
      IPE,
      subOrderOf(order, IPE),
      "accept",
    ).expect(200);

    expect(last.body).toMatchObject({
      status: "captured",
      capturedCents: 15_480,
    });
    const charge = await fakeCharge(await chargeIdOf(order.id));
    expect(charge.capturedCents).toBe(15_480);
    expect(charge.split).toEqual([
      {
        recipientId: "rp_fake_platform",
        amount: 2_053,
        liable: true,
        chargeProcessingFee: true,
      },
      {
        recipientId: "rp_fake_seller-aurora",
        amount: 7_911,
        liable: false,
        chargeProcessingFee: false,
      },
      {
        recipientId: "rp_fake_seller-ipe",
        amount: 5_516,
        liable: false,
        chargeProcessingFee: false,
      },
    ]);
  });

  it("um aceita e outro recusa: captura só a parte aceita e libera o resto", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;

    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    const last = await respond(
      app,
      IPE,
      subOrderOf(order, IPE),
      "decline",
    ).expect(200);

    expect(last.body).toMatchObject({
      status: "captured",
      capturedCents: 8_990,
    });
    const charge = await fakeCharge(await chargeIdOf(order.id));
    expect(charge).toMatchObject({ status: "paid", capturedCents: 8_990 });
    expect(
      last.body.events.map((event: { type: string }) => event.type),
    ).toContain("payment.captured");
  });

  it("todos recusam: cancela a autorização", async () => {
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

    expect(last.body.status).toBe("canceled");
    expect((await fakeCharge(await chargeIdOf(order.id))).status).toBe(
      "canceled",
    );
  });

  it("prazo vencido: quem não respondeu expira e o pedido é liquidado pela tarefa", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    await prisma.order.update({
      where: { id: order.id },
      data: { acceptanceDeadline: new Date(Date.now() - 1_000) },
    });

    const env = app.get<Env>(ENV);
    const run = await request(app.getHttpServer())
      .post("/internal/jobs/run")
      .set("x-jobs-secret", env.JOBS_SECRET)
      .expect(200);
    expect(run.body).toMatchObject({ expiredSubOrders: 1 });

    const after = (
      await request(app.getHttpServer()).get(`/orders/${order.id}`)
    ).body;
    expect(after).toMatchObject({ status: "captured", capturedCents: 8_990 });
    expect(
      after.subOrders.find(
        (subOrder: { sellerId: string }) => subOrder.sellerId === IPE,
      ).status,
    ).toBe("expired");

    // Rodar de novo não muda nada.
    const again = await request(app.getHttpServer())
      .post("/internal/jobs/run")
      .set("x-jobs-secret", env.JOBS_SECRET)
      .expect(200);
    expect(again.body).toMatchObject({ expiredSubOrders: 0 });
  });

  it("tarefa exige o segredo", async () => {
    await request(app.getHttpServer()).post("/internal/jobs/run").expect(401);
    await request(app.getHttpServer())
      .post("/internal/jobs/run")
      .set("x-jobs-secret", "errado")
      .expect(401);
  });

  it("mesma Idempotency-Key devolve o mesmo pedido e não autoriza de novo", async () => {
    const body = cardOrder(TWO_SELLERS);
    const first = await postOrder(app, body, "chave-repetida-1");
    const second = await postOrder(app, body, "chave-repetida-1");

    expect(second.body.id).toBe(first.body.id);
    expect(await prisma.order.count()).toBe(1);
    expect(await prisma.fakeGatewayCharge.count()).toBe(1);
  });

  it("criação simultânea com a mesma chave gera um único pedido", async () => {
    const body = cardOrder(TWO_SELLERS);
    const responses = await Promise.all([
      postOrder(app, body, "chave-simultanea"),
      postOrder(app, body, "chave-simultanea"),
    ]);
    expect(new Set(responses.map((response) => response.body.id)).size).toBe(1);
    expect(await prisma.order.count()).toBe(1);
  });

  it("cartão recusado: pagamento falha e os subpedidos são cancelados", async () => {
    const response = await postOrder(app, cardOrder(TWO_SELLERS, "declined"));

    expect(response.body).toMatchObject({
      status: "payment_failed",
      failureReason: "declined_by_issuer",
    });
    expect(
      response.body.subOrders.every(
        (subOrder: { status: string }) => subOrder.status === "canceled",
      ),
    ).toBe(true);
  });

  it("tempo esgotado: a repetição com a mesma chave recupera a autorização, sem duplicar", async () => {
    const response = await postOrder(app, cardOrder(TWO_SELLERS, "timeout"));

    expect(response.body.status).toBe("authorized");
    expect(await prisma.fakeGatewayCharge.count()).toBe(1);
  });

  it("gateway indisponível: depois das tentativas, o pagamento falha", async () => {
    const response = await postOrder(
      app,
      cardOrder(TWO_SELLERS, "unavailable"),
    );

    expect(response.body).toMatchObject({
      status: "payment_failed",
      failureReason: "gateway_unavailable",
    });
    expect(await prisma.fakeGatewayCharge.count()).toBe(0);
  });

  it("dois aceites simultâneos do mesmo subpedido: só um vale", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    const subOrderId = subOrderOf(order, AURORA);

    const responses = await Promise.all([
      respond(app, AURORA, subOrderId, "accept"),
      respond(app, AURORA, subOrderId, "accept"),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    const accepted = await prisma.orderEvent.count({
      where: { orderId: order.id, type: "sub_order.accepted" },
    });
    expect(accepted).toBe(1);
  });

  it("vendedor não responde pelo subpedido de outro", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, IPE, subOrderOf(order, AURORA), "accept").expect(404);
  });

  it("captura usa o gateway de origem mesmo com outro configurado para pedidos novos", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    const env = app.get<Env>(ENV);
    env.PAYMENT_GATEWAY = "pagarme";
    try {
      await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(
        200,
      );
      const last = await respond(
        app,
        IPE,
        subOrderOf(order, IPE),
        "accept",
      ).expect(200);
      expect(last.body).toMatchObject({ gateway: "fake", status: "captured" });
    } finally {
      env.PAYMENT_GATEWAY = "fake";
    }
  });

  describe("Pix", () => {
    function pixOrder() {
      return {
        items: TWO_SELLERS,
        paymentMethod: "pix",
        buyerEmail: "comprador@example.com",
        shipping: { zipCode: TEST_ZIP_CODE },
      };
    }

    it("aguarda o pagamento com QR Code; pago, vai para os vendedores", async () => {
      const order = (await postOrder(app, pixOrder())).body;
      expect(order.status).toBe("pending_payment");
      expect(order.pix.qrCode).toBeTruthy();

      const paid = await request(app.getHttpServer())
        .post(`/demo/orders/${order.id}/pay-pix`)
        .expect(200);
      expect(paid.body).toMatchObject({
        status: "paid",
        capturedCents: 15_480,
      });
      expect(
        paid.body.subOrders.every(
          (subOrder: { status: string }) =>
            subOrder.status === "awaiting_acceptance",
        ),
      ).toBe(true);
    });

    it("entra inteiro para a plataforma (os vendedores recebem por repasse)", async () => {
      const order = (await postOrder(app, pixOrder())).body;
      const charge = await fakeCharge(await chargeIdOf(order.id));
      expect(charge.split).toEqual([
        {
          recipientId: "rp_fake_platform",
          amount: 15_480,
          liable: true,
          chargeProcessingFee: true,
        },
      ]);
    });

    it("recusa de um vendedor depois do pagamento vira estorno parcial", async () => {
      const order = (await postOrder(app, pixOrder())).body;
      await request(app.getHttpServer())
        .post(`/demo/orders/${order.id}/pay-pix`)
        .expect(200);

      await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(
        200,
      );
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
      expect((await fakeCharge(await chargeIdOf(order.id))).refundedCents).toBe(
        6_490,
      );
    });

    it("todos aceitam: pedido liquidado sem estorno", async () => {
      const order = (await postOrder(app, pixOrder())).body;
      await request(app.getHttpServer())
        .post(`/demo/orders/${order.id}/pay-pix`)
        .expect(200);
      await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(
        200,
      );
      const last = await respond(
        app,
        IPE,
        subOrderOf(order, IPE),
        "accept",
      ).expect(200);
      expect(last.body).toMatchObject({ status: "settled", refundedCents: 0 });
    });
  });

  describe("validação", () => {
    it("exige Idempotency-Key", async () => {
      await request(app.getHttpServer())
        .post("/orders")
        .send(cardOrder(TWO_SELLERS))
        .expect(400);
    });

    it("recusa cartão sem token, quantidade inválida e produto inexistente", async () => {
      await postOrder(app, {
        ...cardOrder(TWO_SELLERS),
        cardToken: undefined,
      }).expect(400);
      await postOrder(
        app,
        cardOrder([{ productId: "prod-camiseta", quantity: 0 }]),
      ).expect(400);
      await postOrder(
        app,
        cardOrder([{ productId: "nao-existe", quantity: 1 }]),
      ).expect(404);
    });

    it("o corpo não aceita preço vindo do cliente", async () => {
      const response = await postOrder(app, {
        ...cardOrder([{ productId: "prod-camiseta", quantity: 1 }]),
        totalCents: 1,
      });
      expect(response.body.totalCents).toBe(8_990);
    });
  });
});
