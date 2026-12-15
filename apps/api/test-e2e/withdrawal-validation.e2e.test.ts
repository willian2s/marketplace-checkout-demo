import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  createApp,
  postOrder,
  resetData,
  respond,
  setFreeShipping,
  subOrderOf,
  TEST_ZIP_CODE,
} from "./app";

const AURORA = "seller-aurora";
const IPE = "seller-ipe"; // caneca: R$ 64,90
const TOKEN = "token-da-validacao-de-saque-nos-e2e-32c";
const ASAAS_ENV = {
  ASAAS_API_KEY: "$aact_hmlg_e2e_sem_rede",
  ASAAS_WEBHOOK_TOKEN: TOKEN,
  ASAAS_DEMO_BUYER_CPF: "00000000000",
};

/**
 * Validação de saque do Asaas: aprova só o estorno Pix que a aplicação pediu.
 * O Asaas fica registrado (sem nenhuma chamada de rede); o pedido nasce no
 * gateway falso e é marcado como do Asaas no banco.
 */
describe("validação de saque do Asaas (E2E)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const previous: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const [name, value] of Object.entries(ASAAS_ENV)) {
      previous[name] = process.env[name];
      process.env[name] = value;
    }
    app = await createApp();
    await setFreeShipping(app, "all");
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    Object.assign(process.env, previous);
    await app.close();
  });

  beforeEach(async () => {
    await resetData(app);
  });

  /** Pix pago, Casa Ipê recusa: estorno de R$ 64,90 da cobrança `pay_e2e`. */
  async function asaasOrderWithDecline() {
    const order = (
      await postOrder(app, {
        items: [
          { productId: "prod-camiseta", quantity: 1 },
          { productId: "prod-caneca", quantity: 1 },
        ],
        paymentMethod: "pix",
        buyerEmail: "comprador@example.com",
        shipping: { zipCode: TEST_ZIP_CODE },
      })
    ).body;
    await request(app.getHttpServer())
      .post(`/demo/orders/${order.id}/pay-pix`)
      .expect(200);
    await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(200);
    await respond(app, IPE, subOrderOf(order, IPE), "decline").expect(200);
    await prisma.order.update({
      where: { id: order.id },
      data: { gateway: "asaas", chargeId: "pay_e2e" },
    });
  }

  function validate(body: unknown, token = TOKEN) {
    return request(app.getHttpServer())
      .post("/webhooks/asaas/withdrawal-validation")
      .set("asaas-access-token", token)
      .set("content-type", "application/json")
      .send(JSON.stringify(body));
  }

  const pixRefund = (payment: string, value: number) => ({
    type: "PIX_REFUND",
    pixRefund: { id: "pixref_1", payment, value, status: "AWAITING_REQUEST" },
  });

  it("aprova o estorno Pix da recusa do vendedor", async () => {
    await asaasOrderWithDecline();
    const response = await validate(pixRefund("pay_e2e", 64.9)).expect(200);
    expect(response.body).toEqual({ status: "APPROVED" });
  });

  it("recusa valor que nenhum estorno pediu e cobrança desconhecida", async () => {
    await asaasOrderWithDecline();
    expect(
      (await validate(pixRefund("pay_e2e", 10)).expect(200)).body,
    ).toMatchObject({
      status: "REFUSED",
    });
    expect(
      (await validate(pixRefund("pay_outro", 64.9)).expect(200)).body,
    ).toMatchObject({ status: "REFUSED" });
  });

  it("recusa qualquer outro saque", async () => {
    const response = await validate({
      type: "TRANSFER",
      transfer: { id: "tra_1", value: 100 },
    }).expect(200);
    expect(response.body).toMatchObject({ status: "REFUSED" });
  });

  it("token errado: 401, sem decidir", async () => {
    await validate(pixRefund("pay_e2e", 64.9), "outro-token").expect(401);
  });
});
