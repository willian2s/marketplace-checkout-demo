import type { INestApplication } from "@nestjs/common";
import { randomUUID } from "node:crypto";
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
  respond,
  setFreeShipping,
  subOrderOf,
  TEST_ZIP_CODE,
} from "./app";

const AURORA = "seller-aurora"; // comissão 12%: vendedor recebe R$ 79,11 da camiseta
const IPE = "seller-ipe"; // comissão 15%: vendedor recebe R$ 55,16 da caneca

const TWO_SELLERS = [
  { productId: "prod-camiseta", quantity: 1 },
  { productId: "prod-caneca", quantity: 1 },
];

describe("repasse aos vendedores (E2E)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let env: Env;

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    env = app.get<Env>(ENV);
    await setFreeShipping(app, "all");
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetData(app);
  });

  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);

  /**
   * Volta as datas do pedido: cobrança há `chargedDaysAgo` dias e entrega dos
   * subpedidos aceitos há `deliveredDaysAgo` (padrão: os 15 dias do vendedor e
   * os 7 do arrependimento já passaram).
   */
  async function pastHoldPeriod(
    orderId: string,
    chargedDaysAgo = 16,
    deliveredDaysAgo = 8,
  ) {
    await prisma.order.update({
      where: { id: orderId },
      data: { chargedAt: daysAgo(chargedDaysAgo) },
    });
    await prisma.subOrder.updateMany({
      where: { orderId, status: "accepted" },
      data: {
        shippedAt: daysAgo(deliveredDaysAgo + 1),
        deliveredAt: daysAgo(deliveredDaysAgo),
      },
    });
  }

  function ship(sellerId: string, subOrderId: string) {
    return request(app.getHttpServer()).post(
      `/sellers/${sellerId}/sub-orders/${subOrderId}/ship`,
    );
  }

  function deliver(subOrderId: string) {
    return request(app.getHttpServer()).post(
      `/demo/sub-orders/${subOrderId}/deliver`,
    );
  }

  async function capturedOrder() {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    await respond(app, IPE, subOrderOf(order, IPE), "accept").expect(200);
    await pastHoldPeriod(order.id);
    return order as {
      id: string;
      subOrders: { id: string; sellerId: string }[];
    };
  }

  function requestPayout(subOrderId: string, key = `payout-${randomUUID()}`) {
    return request(app.getHttpServer())
      .post(`/sub-orders/${subOrderId}/payout`)
      .set("Idempotency-Key", key);
  }

  /** Entrega os webhooks pendentes do gateway falso (tarefa periódica). */
  function runJobs() {
    return request(app.getHttpServer())
      .post("/internal/jobs/run")
      .set("x-jobs-secret", env.JOBS_SECRET)
      .expect(200);
  }

  function sendWebhook(payload: object) {
    const body = JSON.stringify(payload);
    return request(app.getHttpServer())
      .post("/webhooks/fake")
      .set("content-type", "application/json")
      .set(
        FAKE_SIGNATURE_HEADER,
        signWebhook(
          env.FAKE_GATEWAY_WEBHOOK_SECRET,
          body,
          Math.floor(Date.now() / 1000),
        ),
      )
      .send(body);
  }

  async function orderEvents(orderId: string, type: string) {
    return prisma.orderEvent.findMany({ where: { orderId, type } });
  }

  it("repasse pedido fica aguardando e o webhook confirma a transferência", async () => {
    const order = await capturedOrder();
    const subOrderId = subOrderOf(order, AURORA);

    const requested = (await requestPayout(subOrderId).expect(201)).body;
    expect(requested).toMatchObject({
      status: "transfer_requested",
      amountCents: 7_911,
      attempt: 1,
    });
    expect(requested.transferId).toMatch(/^tr_fake/);
    const transfer = await prisma.fakeGatewayTransfer.findUniqueOrThrow({
      where: { id: requested.transferId },
    });
    expect(transfer).toMatchObject({
      recipientId: "rp_fake_seller-aurora",
      amountCents: 7_911,
    });

    await runJobs();

    const payout = (
      await request(app.getHttpServer())
        .get(`/payouts/${requested.id}`)
        .expect(200)
    ).body;
    expect(payout.status).toBe("transferred");
    expect(payout.transferredAt).toBeTruthy();
    expect(await orderEvents(order.id, "payout.transferred")).toHaveLength(1);

    const view = (
      await request(app.getHttpServer()).get(`/orders/${order.id}`).expect(200)
    ).body;
    expect(
      view.subOrders.find(
        (subOrder: { sellerId: string }) => subOrder.sellerId === AURORA,
      ).payout,
    ).toMatchObject({ status: "transferred", amountCents: 7_911 });
  });

  it("pedido de repasse repetido não transfere duas vezes", async () => {
    const order = await capturedOrder();
    const subOrderId = subOrderOf(order, AURORA);

    // Mesma chave, inclusive ao mesmo tempo: o mesmo repasse.
    const same = await Promise.all(
      [1, 2, 3].map(() => requestPayout(subOrderId, "payout-mesma-chave")),
    );
    expect(same.map((response) => response.status)).toEqual([201, 201, 201]);
    expect(new Set(same.map((response) => response.body.id)).size).toBe(1);

    // Outra chave para o mesmo subpedido: recusado.
    const other = await requestPayout(subOrderId).expect(409);
    expect(other.body.message).toBeTruthy();

    expect(await prisma.payout.count()).toBe(1);
    expect(await prisma.fakeGatewayTransfer.count()).toBe(1);
    expect(await orderEvents(order.id, "payout.requested")).toHaveLength(1);

    // Mesma chave com outro subpedido: chave reutilizada com outros dados.
    await requestPayout(subOrderOf(order, IPE), "payout-mesma-chave").expect(
      422,
    );
  });

  it("webhook de repasse duplicado é ignorado", async () => {
    const order = await capturedOrder();
    const requested = (
      await requestPayout(subOrderOf(order, AURORA)).expect(201)
    ).body;
    await runJobs();
    const delivered = await prisma.fakeGatewayEvent.findFirstOrThrow({
      where: { type: "transfer.paid" },
    });

    const again = await sendWebhook(delivered.payload as object).expect(200);
    expect(again.body).toEqual({ received: true, outcome: "duplicate" });

    // Outro evento (id novo) para a mesma transferência: o repasse já
    // concluído não muda nem registra de novo.
    await sendWebhook({
      id: "evt_transfer_atrasado",
      type: "transfer.failed",
      occurred_at: new Date().toISOString(),
      data: { transfer_id: requested.transferId },
    }).expect(200);

    const payout = await prisma.payout.findUniqueOrThrow({
      where: { id: requested.id },
    });
    expect(payout.status).toBe("transferred");
    expect(await orderEvents(order.id, "payout.transferred")).toHaveLength(1);
    expect(await orderEvents(order.id, "payout.failed")).toHaveLength(0);
  });

  it("webhook que chega antes do id da transferência é guardado e aplicado depois", async () => {
    const order = await capturedOrder();
    const requested = (
      await requestPayout(subOrderOf(order, AURORA)).expect(201)
    ).body;
    // Simula a resposta do gateway perdida: o repasse ficou sem o id, e o
    // webhook da transferência sai antes de a API gravá-lo.
    await prisma.payout.update({
      where: { id: requested.id },
      data: { transferId: null },
    });

    // A tarefa entrega o webhook (respondido com 200 e guardado) e depois
    // reenvia o repasse com a mesma chave, recebendo a mesma transferência.
    const jobs = (await runJobs()).body;
    expect(jobs.sentPayouts).toBe(1);
    expect(
      await prisma.webhookEvent.count({ where: { type: "transfer.paid" } }),
    ).toBe(1);

    const payout = await prisma.payout.findUniqueOrThrow({
      where: { id: requested.id },
    });
    expect(payout).toMatchObject({
      status: "transferred",
      transferId: requested.transferId,
    });
    expect(await prisma.earlyTransferOutcome.count()).toBe(0);
    expect(await prisma.fakeGatewayTransfer.count()).toBe(1);
  });

  it("repasse só depois da entrega e do arrependimento", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    await respond(app, IPE, subOrderOf(order, IPE), "accept").expect(200);
    await prisma.order.update({
      where: { id: order.id },
      data: { chargedAt: daysAgo(30) },
    });

    // Cobrado há 30 dias, mas não entregue: sem data de liberação.
    const notDelivered = await requestPayout(subOrderOf(order, AURORA)).expect(
      409,
    );
    expect(notDelivered.body).toMatchObject({
      code: "payout_not_available",
      message:
        "Repasse liberado 7 dias depois da entrega; pedido ainda não entregue",
    });

    // Entregue há 3 dias: ainda dentro dos 7 dias de arrependimento.
    await pastHoldPeriod(order.id, 30, 3);
    const early = await requestPayout(subOrderOf(order, AURORA)).expect(409);
    expect(early.body.code).toBe("payout_not_available");
    expect(early.body.message).toMatch(
      /^Repasse liberado a partir de \d{2}\/\d{2}\/\d{4}$/,
    );
    // Dentro do prazo, a devolução é estornada antes de qualquer repasse.
    await postRefund(app, order.id, {
      subOrderId: subOrderOf(order, IPE),
    }).expect(201);

    await pastHoldPeriod(order.id, 30, 8);
    await requestPayout(subOrderOf(order, AURORA)).expect(201);
    // Subpedido estornado por inteiro: nada a repassar.
    await requestPayout(subOrderOf(order, IPE)).expect(409);
  });

  it("repasse só depois do prazo de liberação do vendedor", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    await respond(app, IPE, subOrderOf(order, IPE), "accept").expect(200);

    // Entregue há 8 dias, mas cobrado há 14: falta o D+15 da Aurora.
    await pastHoldPeriod(order.id, 14, 8);
    const early = await requestPayout(subOrderOf(order, AURORA)).expect(409);
    expect(early.body.code).toBe("payout_not_available");

    const view = (
      await request(app.getHttpServer()).get(`/orders/${order.id}`).expect(200)
    ).body;
    const aurora = view.subOrders.find(
      (subOrder: { sellerId: string }) => subOrder.sellerId === AURORA,
    );
    // Liberação no que vier por último: cobrança + 15 (amanhã), não entrega + 7.
    const availableAt = new Date(aurora.payoutAvailableAt).getTime();
    expect(Math.abs(availableAt - (Date.now() + 86_400_000))).toBeLessThan(
      60_000,
    );

    await pastHoldPeriod(order.id, 16, 8);
    await requestPayout(subOrderOf(order, AURORA)).expect(201);
  });

  it("o prazo de liberação do vendedor não pode ser negativo", async () => {
    await expect(
      prisma.seller.update({
        where: { id: AURORA },
        data: { payoutDelayDays: -1 },
      }),
    ).rejects.toThrow();
  });

  it("vendedor informa o envio e a entrega abre o arrependimento", async () => {
    const order = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    const auroraSub = subOrderOf(order, AURORA);

    // Pedido ainda não cobrado (cartão só autorizado): não pode enviar.
    await ship(AURORA, auroraSub).expect(409);
    await respond(app, AURORA, auroraSub, "accept").expect(200);
    await respond(app, IPE, subOrderOf(order, IPE), "accept").expect(200);

    // Entrega sem envio, envio por outro vendedor: recusados.
    await deliver(auroraSub).expect(409);
    await ship(IPE, auroraSub).expect(404);

    const shipped = (await ship(AURORA, auroraSub).expect(200)).body;
    const sub = shipped.subOrders.find(
      (subOrder: { sellerId: string }) => subOrder.sellerId === AURORA,
    );
    expect(sub.shippedAt).toBeTruthy();
    expect(sub.deliveredAt).toBeNull();
    expect(sub.payoutAvailableAt).toBeNull();
    await ship(AURORA, auroraSub).expect(409);

    const delivered = (await deliver(auroraSub).expect(200)).body;
    const deliveredSub = delivered.subOrders.find(
      (subOrder: { sellerId: string }) => subOrder.sellerId === AURORA,
    );
    expect(deliveredSub.deliveredAt).toBeTruthy();
    // Cobrado agora: vale o D+15 do vendedor, posterior aos 7 dias da entrega.
    const availableAt = new Date(deliveredSub.payoutAvailableAt).getTime();
    expect(Math.abs(availableAt - (Date.now() + 15 * 86_400_000))).toBeLessThan(
      60_000,
    );
    await deliver(auroraSub).expect(409);

    expect(await orderEvents(order.id, "sub_order.shipped")).toHaveLength(1);
    expect(await orderEvents(order.id, "sub_order.delivered")).toHaveLength(1);
  });

  it("repassa a parte do vendedor descontados os estornos", async () => {
    const order = await capturedOrder();
    const subOrderId = subOrderOf(order, AURORA);
    await postRefund(app, order.id, { subOrderId, amountCents: 1_000 }).expect(
      201,
    );
    const subOrder = await prisma.subOrder.findUniqueOrThrow({
      where: { id: subOrderId },
    });

    const payout = (await requestPayout(subOrderId).expect(201)).body;

    expect(subOrder.refundedSellerCents).toBeGreaterThan(0);
    expect(payout.amountCents).toBe(7_911 - subOrder.refundedSellerCents);
  });

  it("depois do repasse, a parte do vendedor não pode ser estornada", async () => {
    const order = await capturedOrder();
    const subOrderId = subOrderOf(order, AURORA);
    await requestPayout(subOrderId).expect(201);

    await postRefund(app, order.id, { subOrderId }).expect(409);
    await postRefund(app, order.id, {}).expect(409);
    // O outro subpedido, sem repasse, continua estornável.
    await postRefund(app, order.id, {
      subOrderId: subOrderOf(order, IPE),
    }).expect(201);
  });

  it("só repassa subpedido aceito de pedido já cobrado", async () => {
    const authorized = (await postOrder(app, cardOrder(TWO_SELLERS))).body;
    await requestPayout(subOrderOf(authorized, AURORA)).expect(409);

    await respond(app, AURORA, subOrderOf(authorized, AURORA), "accept").expect(
      200,
    );
    await respond(app, IPE, subOrderOf(authorized, IPE), "decline").expect(200);
    await pastHoldPeriod(authorized.id);
    // Pedido capturado: a Aurora aceitou, a Casa Ipê recusou.
    await requestPayout(subOrderOf(authorized, IPE)).expect(409);
    await requestPayout(subOrderOf(authorized, AURORA)).expect(201);

    await requestPayout("sub-order-inexistente").expect(404);
  });

  it("Pix liquidado: o vendedor recebe a parte dele por repasse", async () => {
    const order = (
      await postOrder(app, {
        items: TWO_SELLERS,
        paymentMethod: "pix",
        buyerEmail: "comprador@example.com",
        shipping: { zipCode: TEST_ZIP_CODE },
      })
    ).body;
    await request(app.getHttpServer())
      .post(`/demo/orders/${order.id}/pay-pix`)
      .expect(200);
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    await respond(app, IPE, subOrderOf(order, IPE), "accept").expect(200);
    await pastHoldPeriod(order.id);

    const payout = (await requestPayout(subOrderOf(order, IPE)).expect(201))
      .body;
    expect(payout.amountCents).toBe(5_516);
    await runJobs();
    expect(
      (await prisma.payout.findUniqueOrThrow({ where: { id: payout.id } }))
        .status,
    ).toBe("transferred");
  });

  it("transferência recusada pode ser pedida de novo, com nova tentativa", async () => {
    const blocked = "rp_fake_seller-aurora_blocked";
    await prisma.fakeGatewayRecipient.upsert({
      where: { id: blocked },
      create: { id: blocked, name: "Ateliê Aurora (conta recusada)" },
      update: {},
    });
    await prisma.seller.update({
      where: { id: AURORA },
      data: { fakeRecipientId: blocked },
    });
    try {
      const order = await capturedOrder();
      const subOrderId = subOrderOf(order, AURORA);

      const first = (await requestPayout(subOrderId).expect(201)).body;
      await runJobs();
      const failed = await prisma.payout.findUniqueOrThrow({
        where: { id: first.id },
      });
      expect(failed).toMatchObject({
        status: "failed",
        failureReason: "transfer_failed",
      });
      expect(await orderEvents(order.id, "payout.failed")).toHaveLength(1);

      // O vendedor corrigiu a conta, e o financeiro pede de novo.
      await prisma.seller.update({
        where: { id: AURORA },
        data: { fakeRecipientId: "rp_fake_seller-aurora" },
      });
      const retry = (await requestPayout(subOrderId).expect(201)).body;
      expect(retry).toMatchObject({
        id: first.id,
        attempt: 2,
        status: "transfer_requested",
      });
      expect(retry.transferId).not.toBe(first.transferId);
      await runJobs();
      expect(
        (await prisma.payout.findUniqueOrThrow({ where: { id: first.id } }))
          .status,
      ).toBe("transferred");
    } finally {
      await prisma.seller.update({
        where: { id: AURORA },
        data: { fakeRecipientId: "rp_fake_seller-aurora" },
      });
    }
  });

  it("lista os repasses do vendedor", async () => {
    const order = await capturedOrder();
    await requestPayout(subOrderOf(order, AURORA)).expect(201);

    const list = await request(app.getHttpServer())
      .get(`/sellers/${AURORA}/payouts`)
      .expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ sellerId: AURORA, orderId: order.id });
  });
});
