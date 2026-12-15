import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CARD_TOKEN_MAX_LENGTH, cents } from "@checkout-demo/shared";
import { describe, expect, it } from "vitest";
import {
  GatewayInvalidOperationError,
  GatewayTimeoutError,
  GatewayUnavailableError,
  InvalidWebhookError,
} from "../../src/payments/gateway.errors";
import type { GatewayCharge } from "../../src/payments/gateway.port";
import {
  AsaasGateway,
  fromAsaasDateTime,
  fromReais,
  toCharge,
  toReais,
} from "../../src/payments/gateways/asaas/asaas-gateway";
import type { AsaasPayment } from "../../src/payments/gateways/asaas/asaas-gateway";
import type { FetchFn } from "../../src/payments/gateways/asaas/asaas-http";
import { CardEncryption } from "../../src/payments/gateways/asaas/card-encryption";
import { replayFetch } from "./asaas/asaas-recording";
import type { AsaasFixture } from "./asaas/asaas-recording";
import { APPROVED_CARD, encryptCard, SCENARIOS } from "./asaas/scenarios";
import type { ScenarioName } from "./asaas/scenarios";

const FIXTURES = join(__dirname, "asaas/fixtures");
const WEBHOOK_TOKEN = "token-do-webhook-do-contrato-32-caracteres";
const BUYER = {
  name: "Comprador da Demonstração",
  email: "comprador@example.com",
  cpf: "00000000000",
  postalCode: "01310100",
  addressNumber: "100",
  phone: "11999999999",
};

function gatewayWith(fetch: FetchFn, now = new Date()) {
  const cards = new CardEncryption();
  const gateway = new AsaasGateway({
    apiKey: "$aact_hmlg_contrato",
    webhookToken: WEBHOOK_TOKEN,
    cards,
    buyer: BUYER,
    fetch,
    now: () => now,
  });
  return { gateway, cards };
}

/** Roda um cenário contra a gravação: mesmas chamadas, mesmos corpos, sem rede. */
async function replay(scenario: ScenarioName) {
  const fixture = JSON.parse(
    readFileSync(join(FIXTURES, `${scenario}.json`), "utf8"),
  ) as AsaasFixture;
  const { fetch, remaining } = replayFetch(fixture);
  const { gateway, cards } = gatewayWith(fetch, new Date(fixture.recordedAt));
  const result = await SCENARIOS[scenario]({
    gateway,
    cards,
    ids: fixture.ids,
    key: (step) => {
      const key = fixture.keys[step];
      if (!key) throw new Error(`Passo sem chave gravada: ${step}`);
      return key;
    },
    pause: () => Promise.resolve(),
  });
  expect(remaining(), "chamadas gravadas que não aconteceram").toBe(0);
  return result as Record<string, unknown>;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("AsaasGateway: contrato com as respostas gravadas", () => {
  it("cobra o cartão na hora, com split; repetir devolve a mesma cobrança; estorno total devolve o split", async () => {
    const { charged, repeated, partial, refunded, refundedAgain } =
      (await replay("card-split-refund")) as Record<string, GatewayCharge> & {
        partial: Error;
      };

    expect(charged).toMatchObject({
      method: "credit_card",
      status: "paid",
      amount: 10_000,
      capturedAmount: 10_000,
    });
    expect(repeated!.id).toBe(charged!.id);
    // Estorno parcial do cartão no mesmo dia: o Asaas recusa, e para o
    // domínio é "tente depois" (o estorno fica pendente).
    expect(partial).toBeInstanceOf(GatewayUnavailableError);
    expect(refunded).toMatchObject({
      status: "refunded",
      refundedAmount: 10_000,
    });
    // A repetição não estorna de novo: o Asaas já tem o valor estornado.
    expect(refundedAgain).toMatchObject({ status: "refunded" });
  });

  it("recusa do emissor vira cobrança recusada, sem cobrança no Asaas", async () => {
    const { declined } = (await replay("card-declined")) as Record<
      string,
      GatewayCharge
    >;
    expect(declined).toMatchObject({
      status: "failed",
      failureReason: "declined_by_issuer",
      capturedAmount: 0,
    });
    expect(declined!.id).toMatch(/^declined:/);
  });

  it("Pix com split: QR Code, pagamento no sandbox e estorno parcial da parte do vendedor", async () => {
    const { created, paid, refunded } = (await replay(
      "pix-split-refund",
    )) as Record<string, GatewayCharge>;
    expect(created).toMatchObject({ method: "pix", status: "pending" });
    expect(created!.pix?.qrCode).toBeTruthy();
    expect(created!.pix?.expiresAt).toBeInstanceOf(Date);
    expect(paid).toMatchObject({ status: "paid", capturedAmount: 5_000 });
    expect(refunded).toMatchObject({
      status: "partially_refunded",
      refundedAmount: 2_000,
    });
  });
});

describe("AsaasGateway: sem a gravação", () => {
  it("não reserva nem transfere: o Asaas cobra na hora e paga pelo split", async () => {
    const { gateway } = gatewayWith(() => {
      throw new Error("sem rede");
    });
    expect(gateway.capabilities).toEqual({
      deferredCapture: false,
      nativeSplit: true,
    });
    await expect(gateway.authorizeCard()).rejects.toBeInstanceOf(
      GatewayInvalidOperationError,
    );
    await expect(gateway.transfer()).rejects.toBeInstanceOf(
      GatewayInvalidOperationError,
    );
  });

  it("envelope de outra subida da API (ou inválido) vira cartão recusado, sem chamar o Asaas para cobrar", async () => {
    const calls: string[] = [];
    const { gateway } = gatewayWith((input) => {
      calls.push(String(input));
      return Promise.resolve(json(200, { data: [] }));
    });
    const other = new CardEncryption();
    const charge = await gateway.chargeCard({
      cardToken: encryptCard(other, APPROVED_CARD),
      amount: cents(1_000),
      split: [
        {
          recipientId: "platform",
          amount: cents(1_000),
          liable: true,
          chargeProcessingFee: true,
        },
      ],
      idempotencyKey: "order:1:charge",
    });
    expect(charge).toMatchObject({
      status: "failed",
      failureReason: "invalid_card_token",
    });
    // Só a consulta pela referência (idempotência), nenhuma cobrança.
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(
      "/payments?externalReference=order%3A1%3Acharge",
    );
  });

  it("estorno com total diferente do esperado não estorna às cegas", async () => {
    const payment = {
      id: "pay_1",
      billingType: "CREDIT_CARD",
      status: "CONFIRMED",
      value: 100,
      externalReference: "order:1:charge",
      refunds: [{ value: 10, status: "DONE" }],
    };
    const { gateway } = gatewayWith(() => Promise.resolve(json(200, payment)));
    await expect(
      gateway.refund({
        chargeId: "pay_1",
        amount: cents(2_000),
        alreadyRefunded: cents(0),
        idempotencyKey: "refund:2",
      }),
    ).rejects.toBeInstanceOf(GatewayInvalidOperationError);
  });

  it("sem resposta é tempo esgotado; 5xx e 429, indisponível", async () => {
    const timeout = gatewayWith(() => Promise.reject(new Error("socket")));
    await expect(timeout.gateway.getCharge("pay_1")).rejects.toBeInstanceOf(
      GatewayTimeoutError,
    );
    for (const status of [429, 503]) {
      const { gateway } = gatewayWith(() => Promise.resolve(json(status, {})));
      await expect(gateway.getCharge("pay_1")).rejects.toBeInstanceOf(
        GatewayUnavailableError,
      );
    }
  });
});

describe("AsaasGateway: webhooks", () => {
  const { gateway } = gatewayWith(() => Promise.reject(new Error("sem rede")));
  const body = (event: string, payment: Partial<AsaasPayment> = {}) =>
    JSON.stringify({
      id: "evt_1",
      event,
      dateCreated: "2026-12-15 12:00:00",
      payment: {
        id: "pay_1",
        billingType: "PIX",
        status: "RECEIVED",
        value: 50,
        externalReference: "order:1:pix",
        ...payment,
      },
    });
  /** `null`: sem o cabeçalho. */
  const parse = (rawBody: string, token: string | null = WEBHOOK_TOKEN) =>
    gateway.parseWebhook({
      headers: token === null ? {} : { "asaas-access-token": token },
      rawBody,
    });

  it("confere o token antes de tudo", () => {
    expect(() => parse(body("PAYMENT_RECEIVED"), null)).toThrow(
      InvalidWebhookError,
    );
    expect(() => parse(body("PAYMENT_RECEIVED"), "outro-token")).toThrow(
      InvalidWebhookError,
    );
  });

  it("traduz os eventos que o domínio usa e ignora os outros", () => {
    expect(parse(body("PAYMENT_RECEIVED"))).toEqual({
      id: "evt_1",
      type: "charge.paid",
      occurredAt: new Date("2026-12-15T15:00:00.000Z"),
      chargeId: "pay_1",
      amount: 5_000,
    });
    expect(parse(body("PAYMENT_OVERDUE"))).toMatchObject({
      type: "charge.payment_failed",
      reason: "pix_expired",
    });
    expect(
      parse(
        body("PAYMENT_PARTIALLY_REFUNDED", {
          refunds: [{ value: 20, status: "DONE" }],
        } as Partial<AsaasPayment>),
      ),
    ).toMatchObject({ type: "charge.refunded", amount: 2_000 });
    expect(parse(body("PAYMENT_CREATED"))).toBeNull();
  });
});

describe("Asaas: conversões", () => {
  it("reais e centavos sem erro de ponto flutuante", () => {
    expect(toReais(cents(1_999))).toBe(19.99);
    expect(fromReais(19.99)).toBe(1_999);
    expect(fromReais(0.1 + 0.2)).toBe(30);
  });

  it("datas do Asaas estão no horário de São Paulo", () => {
    expect(fromAsaasDateTime("2026-12-15 23:59:59").toISOString()).toBe(
      "2026-12-16T02:59:59.000Z",
    );
  });

  it("estado da cobrança pelo total estornado", () => {
    const base = {
      id: "pay_1",
      billingType: "CREDIT_CARD",
      value: 100,
      externalReference: null,
    };
    expect(toCharge({ ...base, status: "CONFIRMED" }).status).toBe("paid");
    expect(
      toCharge({
        ...base,
        status: "CONFIRMED",
        refunds: [{ value: 30, status: "PENDING" }],
      }).status,
    ).toBe("partially_refunded");
    expect(
      toCharge({
        ...base,
        status: "REFUNDED",
        refunds: [
          { value: 100, status: "DONE" },
          { value: 5, status: "CANCELLED" },
        ],
      }),
    ).toMatchObject({ status: "refunded", refundedAmount: 10_000 });
    expect(
      toCharge({ ...base, billingType: "PIX", status: "OVERDUE" }),
    ).toMatchObject({
      status: "failed",
      failureReason: "pix_expired",
    });
  });
});

describe("CardEncryption", () => {
  it("o envelope cabe no limite do cardToken do pedido", () => {
    const token = encryptCard(new CardEncryption(), APPROVED_CARD);
    expect(token.length).toBeGreaterThan(200);
    expect(token.length).toBeLessThanOrEqual(CARD_TOKEN_MAX_LENGTH);
  });

  it("decifra o envelope do checkout e recusa o de outra chave", () => {
    const cards = new CardEncryption();
    expect(cards.decrypt(encryptCard(cards, APPROVED_CARD))).toMatchObject({
      number: APPROVED_CARD,
      expiryMonth: "12",
    });
    expect(
      cards.decrypt(encryptCard(new CardEncryption(), APPROVED_CARD)),
    ).toBeNull();
    expect(cards.decrypt("tok_fake_approved_1")).toBeNull();
  });
});
