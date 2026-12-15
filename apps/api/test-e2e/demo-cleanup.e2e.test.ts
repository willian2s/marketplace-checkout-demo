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
} from "./app";

/** Limpeza diária da demonstração pública (`POST /internal/jobs/cleanup`). */
describe("limpeza da demonstração (E2E)", () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let env: Env;

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    env = app.get<Env>(ENV);
  });

  afterAll(async () => {
    env.DEMO_CLEANUP_ENABLED = false;
    env.PAYMENT_GATEWAY = "fake";
    await app.close();
  });

  beforeEach(async () => {
    env.DEMO_CLEANUP_ENABLED = false;
    await resetData(app);
  });

  function cleanUp(secret = env.JOBS_SECRET) {
    return request(app.getHttpServer())
      .post("/internal/jobs/cleanup")
      .set("x-jobs-secret", secret);
  }

  it("sem DEMO_CLEANUP_ENABLED a rota não existe", async () => {
    await cleanUp().expect(404);
  });

  it("com outro gateway nos pedidos novos também não", async () => {
    env.DEMO_CLEANUP_ENABLED = true;
    env.PAYMENT_GATEWAY = "asaas";
    try {
      await cleanUp().expect(404);
    } finally {
      env.PAYMENT_GATEWAY = "fake";
    }
  });

  it("exige o segredo das tarefas", async () => {
    env.DEMO_CLEANUP_ENABLED = true;
    await cleanUp("outro-segredo").expect(401);
  });

  it("apaga os pedidos, devolve os usos de cupom e restaura o catálogo", async () => {
    env.DEMO_CLEANUP_ENABLED = true;
    await setFreeShipping(app, "all");
    await postOrder(app, {
      ...cardOrder([
        { productId: "prod-camiseta", quantity: 1 },
        { productId: "prod-caneca", quantity: 1 },
      ]),
      couponCode: "BEMVINDO10",
    }).expect(201);
    await prisma.product.update({
      where: { id: "prod-camiseta" },
      data: { priceCents: 1 },
    });
    expect(
      (await prisma.coupon.findUniqueOrThrow({ where: { code: "BEMVINDO10" } }))
        .usedCount,
    ).toBe(1);

    const response = await cleanUp().expect(200);

    expect(response.body).toEqual({ deletedOrders: 1 });
    expect(await prisma.order.count()).toBe(0);
    expect(await prisma.fakeGatewayCharge.count()).toBe(0);
    expect(
      (await prisma.coupon.findUniqueOrThrow({ where: { code: "BEMVINDO10" } }))
        .usedCount,
    ).toBe(0);
    expect(
      (
        await prisma.product.findUniqueOrThrow({
          where: { id: "prod-camiseta" },
        })
      ).priceCents,
    ).toBe(8_990);
    expect(
      (
        await prisma.seller.findUniqueOrThrow({
          where: { id: "seller-aurora" },
        })
      ).freeShippingThresholdCents,
    ).toBe(15_000);
  });
});
