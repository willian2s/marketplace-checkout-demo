import { cents, fakeCardToken } from "@checkout-demo/shared";
import { beforeEach, describe, expect, it } from "vitest";
import {
  GatewayInvalidOperationError,
  GatewayNotFoundError,
  GatewayTimeoutError,
  GatewayUnavailableError,
  IdempotencyConflictError,
  InvalidWebhookError,
} from "../../src/payments/gateway.errors";
import type { SplitRule } from "../../src/payments/gateway.port";
import {
  FAKE_BLOCKED_RECIPIENT_SUFFIX,
  FakeGateway,
} from "../../src/payments/gateways/fake/fake-gateway";
import { InMemoryFakeGatewayStore } from "../../src/payments/gateways/fake/in-memory-fake-gateway.store";
import {
  FAKE_SIGNATURE_HEADER,
  signWebhook,
} from "../../src/payments/gateways/fake/webhook-signature";

const SECRET = "segredo-de-teste-com-mais-de-32-caracteres";
const NOW = new Date("2026-11-10T12:00:00Z");

function setup() {
  const store = new InMemoryFakeGatewayStore();
  let sequence = 0;
  let now = NOW;
  const gateway = new FakeGateway(store, {
    webhookSecret: SECRET,
    now: () => now,
    newId: (prefix) => `${prefix}_${++sequence}`,
  });
  return { store, gateway, setNow: (date: Date) => (now = date) };
}

function split(
  platform: string,
  seller: string,
  platformAmount: number,
  sellerAmount: number,
): SplitRule[] {
  return [
    {
      recipientId: platform,
      amount: cents(platformAmount),
      liable: true,
      chargeProcessingFee: true,
    },
    {
      recipientId: seller,
      amount: cents(sellerAmount),
      liable: false,
      chargeProcessingFee: false,
    },
  ];
}

describe("FakeGateway", () => {
  let ctx: ReturnType<typeof setup>;
  let platform: string;
  let seller: string;

  beforeEach(async () => {
    ctx = setup();
    platform = (
      await ctx.gateway.createRecipient({
        name: "Plataforma",
        idempotencyKey: "rp-1",
      })
    ).recipientId;
    seller = (
      await ctx.gateway.createRecipient({
        name: "Vendedor",
        idempotencyKey: "rp-2",
      })
    ).recipientId;
  });

  describe("autorização de cartão", () => {
    it("aprova e reserva o valor sem capturar", async () => {
      const charge = await ctx.gateway.authorizeCard({
        cardToken: fakeCardToken("approved", "a"),
        amount: cents(10_000),
        idempotencyKey: "auth-1",
      });
      expect(charge).toMatchObject({
        status: "authorized",
        amount: 10_000,
        capturedAmount: 0,
      });
    });

    it("recusa com o motivo e emite o evento de falha", async () => {
      const charge = await ctx.gateway.authorizeCard({
        cardToken: fakeCardToken("declined", "a"),
        amount: cents(10_000),
        idempotencyKey: "auth-1",
      });
      expect(charge).toMatchObject({
        status: "failed",
        failureReason: "declined_by_issuer",
      });
      const events = await ctx.store.pendingEvents(10);
      expect(events.map((event) => event.type)).toEqual([
        "charge.payment_failed",
      ]);
    });

    it("indisponível não cria nada", async () => {
      await expect(
        ctx.gateway.authorizeCard({
          cardToken: fakeCardToken("unavailable", "a"),
          amount: cents(10_000),
          idempotencyKey: "auth-1",
        }),
      ).rejects.toBeInstanceOf(GatewayUnavailableError);
    });

    it("tempo esgotado: a autorização existe e repetir com a mesma chave a devolve", async () => {
      const input = {
        cardToken: fakeCardToken("timeout", "a"),
        amount: cents(10_000),
        idempotencyKey: "auth-1",
      };
      await expect(ctx.gateway.authorizeCard(input)).rejects.toBeInstanceOf(
        GatewayTimeoutError,
      );

      const retry = await ctx.gateway.authorizeCard(input);
      const again = await ctx.gateway.authorizeCard(input);
      expect(retry.status).toBe("authorized");
      expect(again.id).toBe(retry.id);
    });

    it("mesma chave devolve a mesma cobrança; com outros dados é conflito", async () => {
      const input = {
        cardToken: fakeCardToken("approved", "a"),
        amount: cents(500),
        idempotencyKey: "k",
      };
      const first = await ctx.gateway.authorizeCard(input);
      const second = await ctx.gateway.authorizeCard(input);
      expect(second.id).toBe(first.id);

      await expect(
        ctx.gateway.authorizeCard({ ...input, amount: cents(600) }),
      ).rejects.toBeInstanceOf(IdempotencyConflictError);
    });

    it("recusa token que não é do tokenizador falso", async () => {
      await expect(
        ctx.gateway.authorizeCard({
          cardToken: "4000000000000010",
          amount: cents(100),
          idempotencyKey: "k",
        }),
      ).rejects.toBeInstanceOf(GatewayInvalidOperationError);
    });
  });

  describe("captura e cancelamento", () => {
    async function authorize(amount = 10_000) {
      return ctx.gateway.authorizeCard({
        cardToken: fakeCardToken("approved", "a"),
        amount: cents(amount),
        idempotencyKey: `auth-${amount}`,
      });
    }

    it("captura parcial com split e libera o restante", async () => {
      const charge = await authorize();
      const captured = await ctx.gateway.capture({
        chargeId: charge.id,
        amount: cents(6_000),
        split: split(platform, seller, 900, 5_100),
        idempotencyKey: "cap-1",
      });
      expect(captured).toMatchObject({ status: "paid", capturedAmount: 6_000 });
    });

    it("captura repetida com a mesma chave não falha nem duplica o evento", async () => {
      const charge = await authorize();
      const input = {
        chargeId: charge.id,
        amount: cents(10_000),
        split: split(platform, seller, 1_000, 9_000),
        idempotencyKey: "cap-1",
      };
      await ctx.gateway.capture(input);
      await ctx.gateway.capture(input);
      const paid = (await ctx.store.pendingEvents(10)).filter(
        (event) => event.type === "charge.paid",
      );
      expect(paid).toHaveLength(1);
    });

    it("recusa captura maior que o autorizado, split que não fecha e recebedor inexistente", async () => {
      const charge = await authorize();
      await expect(
        ctx.gateway.capture({
          chargeId: charge.id,
          amount: cents(10_001),
          split: split(platform, seller, 1_001, 9_000),
          idempotencyKey: "a",
        }),
      ).rejects.toBeInstanceOf(GatewayInvalidOperationError);
      await expect(
        ctx.gateway.capture({
          chargeId: charge.id,
          amount: cents(10_000),
          split: split(platform, seller, 1_000, 8_999),
          idempotencyKey: "b",
        }),
      ).rejects.toBeInstanceOf(GatewayInvalidOperationError);
      await expect(
        ctx.gateway.capture({
          chargeId: charge.id,
          amount: cents(10_000),
          split: split(platform, "rp_inexistente", 1_000, 9_000),
          idempotencyKey: "c",
        }),
      ).rejects.toBeInstanceOf(GatewayNotFoundError);
    });

    it("operação que falha não deixa rastro (a transação é desfeita)", async () => {
      const charge = await authorize();
      await expect(
        ctx.gateway.capture({
          chargeId: charge.id,
          amount: cents(10_001),
          split: split(platform, seller, 1_001, 9_000),
          idempotencyKey: "x",
        }),
      ).rejects.toThrow();
      expect((await ctx.gateway.getCharge(charge.id)).status).toBe(
        "authorized",
      );
    });

    it("cancela autorização e não deixa capturar depois", async () => {
      const charge = await authorize();
      const canceled = await ctx.gateway.cancel({
        chargeId: charge.id,
        idempotencyKey: "can-1",
      });
      expect(canceled.status).toBe("canceled");
      await expect(
        ctx.gateway.capture({
          chargeId: charge.id,
          amount: cents(10_000),
          split: split(platform, seller, 1_000, 9_000),
          idempotencyKey: "cap",
        }),
      ).rejects.toBeInstanceOf(GatewayInvalidOperationError);
    });
  });

  describe("estorno", () => {
    it("parcial e depois total, sem passar do capturado", async () => {
      const charge = await ctx.gateway.authorizeCard({
        cardToken: fakeCardToken("approved", "a"),
        amount: cents(10_000),
        idempotencyKey: "auth",
      });
      await ctx.gateway.capture({
        chargeId: charge.id,
        amount: cents(8_000),
        split: split(platform, seller, 800, 7_200),
        idempotencyKey: "cap",
      });

      const partial = await ctx.gateway.refund({
        chargeId: charge.id,
        amount: cents(3_000),
        idempotencyKey: "r1",
      });
      expect(partial).toMatchObject({
        status: "partially_refunded",
        refundedAmount: 3_000,
      });

      await expect(
        ctx.gateway.refund({
          chargeId: charge.id,
          amount: cents(5_001),
          idempotencyKey: "r2",
        }),
      ).rejects.toBeInstanceOf(GatewayInvalidOperationError);

      const full = await ctx.gateway.refund({
        chargeId: charge.id,
        amount: cents(5_000),
        idempotencyKey: "r3",
      });
      expect(full).toMatchObject({ status: "refunded", refundedAmount: 8_000 });
    });

    it("estorno repetido com a mesma chave não estorna duas vezes", async () => {
      const charge = await ctx.gateway.authorizeCard({
        cardToken: fakeCardToken("approved", "a"),
        amount: cents(1_000),
        idempotencyKey: "auth",
      });
      await ctx.gateway.capture({
        chargeId: charge.id,
        amount: cents(1_000),
        split: split(platform, seller, 100, 900),
        idempotencyKey: "cap",
      });
      await ctx.gateway.refund({
        chargeId: charge.id,
        amount: cents(400),
        idempotencyKey: "r",
      });
      const again = await ctx.gateway.refund({
        chargeId: charge.id,
        amount: cents(400),
        idempotencyKey: "r",
      });
      expect(again.refundedAmount).toBe(400);
    });
  });

  describe("Pix", () => {
    it("fica pendente até o pagamento simulado e leva o split na criação", async () => {
      const charge = await ctx.gateway.createPixCharge({
        amount: cents(5_000),
        split: split(platform, seller, 500, 4_500),
        expiresInSeconds: 900,
        idempotencyKey: "pix-1",
      });
      expect(charge.status).toBe("pending");
      expect(charge.pix?.qrCode).toContain(charge.id);

      const paid = await ctx.gateway.simulatePixPayment(charge.id);
      expect(paid).toMatchObject({ status: "paid", capturedAmount: 5_000 });
    });

    it("Pix vencido falha em vez de ser pago", async () => {
      const charge = await ctx.gateway.createPixCharge({
        amount: cents(5_000),
        split: split(platform, seller, 500, 4_500),
        expiresInSeconds: 60,
        idempotencyKey: "pix-1",
      });
      ctx.setNow(new Date(NOW.getTime() + 61_000));
      const result = await ctx.gateway.simulatePixPayment(charge.id);
      expect(result).toMatchObject({
        status: "failed",
        failureReason: "pix_expired",
      });
    });
  });

  describe("transferência", () => {
    it("fica pendente e a confirmação vai para o webhook", async () => {
      const transfer = await ctx.gateway.transfer({
        recipientId: seller,
        amount: cents(9_000),
        idempotencyKey: "t",
      });
      const again = await ctx.gateway.transfer({
        recipientId: seller,
        amount: cents(9_000),
        idempotencyKey: "t",
      });
      expect(transfer.status).toBe("pending");
      expect(again.id).toBe(transfer.id);
      const events = (await ctx.store.pendingEvents(10)).filter(
        (event) => event.type === "transfer.paid",
      );
      expect(events).toHaveLength(1);
    });

    it("recebedor bloqueado tem a transferência recusada por webhook", async () => {
      const blocked = `rp_fake_conta${FAKE_BLOCKED_RECIPIENT_SUFFIX}`;
      await ctx.store.transaction((tx) =>
        tx.insertRecipient({ id: blocked, name: "Conta recusada" }),
      );

      await ctx.gateway.transfer({
        recipientId: blocked,
        amount: cents(500),
        idempotencyKey: "b",
      });
      const types = (await ctx.store.pendingEvents(10)).map(
        (event) => event.type,
      );
      expect(types).toContain("transfer.failed");
      expect(types).not.toContain("transfer.paid");
    });
  });

  describe("webhook", () => {
    async function signedEvent() {
      const charge = await ctx.gateway.authorizeCard({
        cardToken: fakeCardToken("declined", "a"),
        amount: cents(100),
        idempotencyKey: "a",
      });
      const [event] = await ctx.store.pendingEvents(1);
      const rawBody = JSON.stringify(event!.payload);
      return { charge, rawBody, timestamp: Math.floor(NOW.getTime() / 1000) };
    }

    it("aceita assinatura válida e normaliza o evento", async () => {
      const { charge, rawBody, timestamp } = await signedEvent();
      const event = ctx.gateway.parseWebhook({
        headers: {
          [FAKE_SIGNATURE_HEADER]: signWebhook(SECRET, rawBody, timestamp),
        },
        rawBody,
      });
      expect(event).toMatchObject({
        type: "charge.payment_failed",
        chargeId: charge.id,
        reason: "declined_by_issuer",
      });
    });

    it("recusa assinatura ausente, de outro segredo, corpo alterado ou antiga", async () => {
      const { rawBody, timestamp } = await signedEvent();
      const cases = [
        { headers: {}, rawBody },
        {
          headers: {
            [FAKE_SIGNATURE_HEADER]: signWebhook(
              "outro-segredo",
              rawBody,
              timestamp,
            ),
          },
          rawBody,
        },
        {
          headers: {
            [FAKE_SIGNATURE_HEADER]: signWebhook(SECRET, rawBody, timestamp),
          },
          rawBody: rawBody.replace("charge.payment_failed", "charge.paid"),
        },
        {
          headers: {
            [FAKE_SIGNATURE_HEADER]: signWebhook(
              SECRET,
              rawBody,
              timestamp - 301,
            ),
          },
          rawBody,
        },
      ];
      for (const webhook of cases) {
        expect(() => ctx.gateway.parseWebhook(webhook)).toThrow(
          InvalidWebhookError,
        );
      }
    });
  });
});
