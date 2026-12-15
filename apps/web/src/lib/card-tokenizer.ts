import {
  cardEnvelopeToken,
  fakeCardToken,
  scenarioFromCardNumber,
} from "@checkout-demo/shared";
import type {
  CardEncryptionKey,
  CardEnvelopePayload,
} from "@checkout-demo/shared";

/**
 * Tokenizador de cartão: roda no navegador e devolve só um token. No gateway
 * falso, número, validade e CVV nunca saem daqui. No Asaas, que não tokeniza
 * no navegador, o "token" é o cartão cifrado com a chave pública da API
 * (decisão 9 da spec): só a API decifra, em memória, para tokenizar lá.
 */
export interface CardData {
  number: string;
  holder: string;
  expiry: string;
  cvv: string;
}

export interface CardTokenizer {
  tokenize(card: CardData): Promise<{ token: string; last4: string }>;
}

export class CardValidationError extends Error {
  constructor(
    readonly field: keyof CardData,
    message: string,
  ) {
    super(message);
    this.name = "CardValidationError";
  }
}

/** Validação local mínima, a mesma que um SDK de provedor faria. */
function validate(card: CardData): string {
  const digits = card.number.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) {
    throw new CardValidationError("number", "Número do cartão inválido");
  }
  if (card.holder.trim().length < 2) {
    throw new CardValidationError(
      "holder",
      "Informe o nome impresso no cartão",
    );
  }
  const expiry = /^(\d{2})\/(\d{2})$/.exec(card.expiry.trim());
  const month = expiry ? Number(expiry[1]) : 0;
  if (!expiry || month < 1 || month > 12) {
    throw new CardValidationError("expiry", "Validade no formato MM/AA");
  }
  const year = 2000 + Number(expiry[2]);
  const now = new Date();
  if (
    year < now.getFullYear() ||
    (year === now.getFullYear() && month < now.getMonth() + 1)
  ) {
    throw new CardValidationError("expiry", "Cartão vencido");
  }
  if (!/^\d{3,4}$/.test(card.cvv)) {
    throw new CardValidationError("cvv", "CVV com 3 ou 4 dígitos");
  }
  return digits;
}

/** Tokenizador do gateway falso: o número de teste escolhe o cenário. */
export const fakeCardTokenizer: CardTokenizer = {
  async tokenize(card) {
    const digits = validate(card);
    const scenario = scenarioFromCardNumber(digits);
    if (!scenario) {
      throw new CardValidationError(
        "number",
        "Use um dos cartões de teste listados (demonstração)",
      );
    }
    return {
      token: fakeCardToken(scenario, crypto.randomUUID().slice(0, 8)),
      last4: digits.slice(-4),
    };
  },
};

function toBase64Url(bytes: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/**
 * Tokenizador do Asaas: cifra o cartão com a chave pública da API (RSA-OAEP
 * com SHA-256, Web Crypto). O envelope diz qual chave usou; se a API
 * reiniciou, ela recusa e o comprador recarrega a página.
 */
export function encryptingCardTokenizer(key: CardEncryptionKey): CardTokenizer {
  return {
    async tokenize(card) {
      const digits = validate(card);
      const [month, year] = card.expiry.trim().split("/");
      const payload: CardEnvelopePayload = {
        number: digits,
        holderName: card.holder.trim(),
        expiryMonth: month!,
        expiryYear: `20${year}`,
        ccv: card.cvv,
      };
      const publicKey = await crypto.subtle.importKey(
        "jwk",
        { ...key.jwk, alg: "RSA-OAEP-256", ext: true },
        { name: "RSA-OAEP", hash: "SHA-256" },
        false,
        ["encrypt"],
      );
      const cipher = await crypto.subtle.encrypt(
        { name: "RSA-OAEP" },
        publicKey,
        new TextEncoder().encode(JSON.stringify(payload)),
      );
      return {
        token: cardEnvelopeToken(key.keyId, toBase64Url(cipher)),
        last4: digits.slice(-4),
      };
    },
  };
}
