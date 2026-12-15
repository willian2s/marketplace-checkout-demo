import { constants, createPublicKey, publicEncrypt } from "node:crypto";
import { cardEnvelopeToken, cents } from "@checkout-demo/shared";
import type { CardEnvelopePayload } from "@checkout-demo/shared";
import { ASAAS_PLATFORM_RECIPIENT } from "../../../src/payments/gateways/asaas/asaas-gateway";
import type { AsaasGateway } from "../../../src/payments/gateways/asaas/asaas-gateway";
import type { CardEncryption } from "../../../src/payments/gateways/asaas/card-encryption";
import { GatewayUnavailableError } from "../../../src/payments/gateway.errors";

/**
 * Cenários do contrato com o Asaas. O mesmo código grava (no sandbox, por
 * `npm run asaas:record`) e reproduz (no teste, sem rede): o que o teste
 * confere é o que o adaptador fez de verdade no sandbox.
 */
export interface ScenarioContext {
  gateway: AsaasGateway;
  cards: CardEncryption;
  ids: Record<string, string>;
  /** Chave de idempotência do passo (nova na gravação, a gravada na reprodução). */
  key: (step: string) => string;
  /** Espera de verdade na gravação; na reprodução, não espera. */
  pause: (ms: number) => Promise<void>;
}

/**
 * Repete enquanto o Asaas pedir para tentar de novo (`GatewayUnavailableError`),
 * como a tarefa periódica faria. As tentativas ficam na gravação.
 */
async function untilAvailable<T>(
  pause: ScenarioContext["pause"],
  call: () => Promise<T>,
): Promise<{ result: T; attempts: number }> {
  for (let attempts = 1; ; attempts++) {
    try {
      return { result: await call(), attempts };
    } catch (error) {
      if (!(error instanceof GatewayUnavailableError) || attempts >= 10) {
        throw error;
      }
      await pause(3_000);
    }
  }
}

/** Cartões do sandbox (`ASAAS_SANDBOX_TEST_CARDS`). */
export const APPROVED_CARD = "5162306219378829";
export const DECLINED_CARD = "5184019740373151";

/** Cifra um cartão como o checkout faz no navegador (Web Crypto), com a chave da API. */
export function encryptCard(cards: CardEncryption, number: string): string {
  const { keyId, jwk } = cards.publicKey();
  const card: CardEnvelopePayload = {
    number,
    holderName: "COMPRADOR TESTE",
    expiryMonth: "12",
    expiryYear: "2030",
    ccv: "123",
  };
  const cipher = publicEncrypt(
    {
      key: createPublicKey({ key: jwk, format: "jwk" }),
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    Buffer.from(JSON.stringify(card)),
  );
  return cardEnvelopeToken(keyId, cipher.toString("base64url"));
}

/** Split de R$ 100,00: R$ 60,00 para o vendedor, o resto para a plataforma. */
function split(walletId: string, total: number, seller: number) {
  return [
    {
      recipientId: ASAAS_PLATFORM_RECIPIENT,
      amount: cents(total - seller),
      liable: true,
      chargeProcessingFee: true,
    },
    {
      recipientId: walletId,
      amount: cents(seller),
      liable: false,
      chargeProcessingFee: false,
    },
  ];
}

export const SCENARIOS = {
  /**
   * Cartão cobrado na hora com split; repetir com a mesma chave devolve a
   * mesma cobrança; o estorno parcial no mesmo dia é recusado (fica para o
   * dia seguinte); o total, com a parte do vendedor devolvida, passa; e
   * repetir o estorno não estorna de novo.
   */
  "card-split-refund": async ({
    gateway,
    cards,
    ids,
    key,
  }: ScenarioContext) => {
    const wallet = ids.sellerWallet!;
    const input = {
      cardToken: encryptCard(cards, APPROVED_CARD),
      amount: cents(10_000),
      split: split(wallet, 10_000, 6_000),
      idempotencyKey: key("charge"),
    };
    const charged = await gateway.chargeCard(input);
    const repeated = await gateway.chargeCard(input);
    const partial = await gateway
      .refund({
        chargeId: charged.id,
        amount: cents(1_000),
        split: [{ recipientId: wallet, amount: cents(600) }],
        alreadyRefunded: cents(0),
        idempotencyKey: key("partial"),
      })
      .then(
        () => null,
        (error: Error) => error,
      );
    const refund = {
      chargeId: charged.id,
      amount: cents(10_000),
      split: [{ recipientId: wallet, amount: cents(6_000) }],
      alreadyRefunded: cents(0),
      idempotencyKey: key("refund"),
    };
    const refunded = await gateway.refund(refund);
    const refundedAgain = await gateway.refund(refund);
    return { charged, repeated, partial, refunded, refundedAgain };
  },

  /** Recusa do emissor: cobrança `failed`, sem cobrança criada no Asaas. */
  "card-declined": async ({ gateway, cards, ids, key }: ScenarioContext) => {
    const declined = await gateway.chargeCard({
      cardToken: encryptCard(cards, DECLINED_CARD),
      amount: cents(5_000),
      split: split(ids.sellerWallet!, 5_000, 3_000),
      idempotencyKey: key("charge"),
    });
    return { declined };
  },

  /**
   * Pix com split: QR Code na criação, pagamento confirmado no sandbox e
   * estorno parcial no mesmo dia, com a parte do vendedor devolvida.
   */
  "pix-split-refund": async ({ gateway, ids, key, pause }: ScenarioContext) => {
    const wallet = ids.sellerWallet!;
    const created = await gateway.createPixCharge({
      amount: cents(5_000),
      split: split(wallet, 5_000, 3_000),
      expiresInSeconds: 1_800,
      idempotencyKey: key("pix"),
    });
    const paid = await gateway.confirmSandboxPix(created.id);
    // Logo depois do pagamento, o Asaas pede para tentar de novo.
    const { result: refunded, attempts } = await untilAvailable(pause, () =>
      gateway.refund({
        chargeId: created.id,
        amount: cents(2_000),
        split: [{ recipientId: wallet, amount: cents(1_200) }],
        alreadyRefunded: cents(0),
        idempotencyKey: key("refund"),
      }),
    );
    return { created, paid, refunded, attempts };
  },
} as const;

export type ScenarioName = keyof typeof SCENARIOS;
