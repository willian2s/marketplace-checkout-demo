import type { INestApplication } from "@nestjs/common";
import type { Express } from "express";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RATE_LIMITS } from "../src/common/rate-limit";
import { ENV } from "../src/config/config.module";
import type { Env } from "../src/config/env";
import { createApp } from "./app";

/** Limite por IP da demonstração pública, atrás de um proxy (como no Render). */
describe("limite de requisições por IP (E2E)", () => {
  let app: INestApplication;
  let env: Env;

  beforeAll(async () => {
    app = await createApp();
    env = app.get<Env>(ENV);
    // Como main.ts com TRUST_PROXY_HOPS=1.
    app.getHttpAdapter().getInstance<Express>().set("trust proxy", 1);
  });

  afterAll(async () => {
    env.RATE_LIMIT_ENABLED = false;
    await app.close();
  });

  // Corpo inválido: a API responde 400 sem criar nada, mas a requisição conta.
  function postOrder(forwardedFor: string) {
    return request(app.getHttpServer())
      .post("/orders")
      .set("x-forwarded-for", forwardedFor)
      .send({});
  }

  it("desligado, não limita", async () => {
    env.RATE_LIMIT_ENABLED = false;
    for (let i = 0; i <= RATE_LIMITS.orders; i++) {
      await postOrder("203.0.113.1").expect(400);
    }
  });

  it("ligado, bloqueia o mesmo IP com 429 e Retry-After, e não os outros", async () => {
    env.RATE_LIMIT_ENABLED = true;
    for (let i = 0; i < RATE_LIMITS.orders; i++) {
      await postOrder("203.0.113.2").expect(400);
    }
    const blocked = await postOrder("203.0.113.2").expect(429);
    expect(blocked.body).toMatchObject({ code: "rate_limited" });
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);

    await postOrder("203.0.113.3").expect(400);
    // Leituras e o health check têm contagem própria.
    await request(app.getHttpServer())
      .get("/catalog")
      .set("x-forwarded-for", "203.0.113.2")
      .expect(200);
    await request(app.getHttpServer())
      .get("/health")
      .set("x-forwarded-for", "203.0.113.2")
      .expect(200);
  });

  it("um X-Forwarded-For forjado pelo cliente não troca o IP contado", async () => {
    env.RATE_LIMIT_ENABLED = true;
    // O proxy acrescenta o IP real (203.0.113.4) ao fim do que o cliente mandou.
    for (let i = 0; i < RATE_LIMITS.orders; i++) {
      await postOrder(`198.51.100.${i}, 203.0.113.4`).expect(400);
    }
    await postOrder("198.51.100.99, 203.0.113.4").expect(429);
  });
});
