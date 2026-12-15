import {
  constants,
  generateKeyPairSync,
  privateDecrypt,
  randomUUID,
} from "node:crypto";
import type { KeyObject } from "node:crypto";
import { parseCardEnvelopeToken } from "@checkout-demo/shared";
import type {
  CardEncryptionKey,
  CardEnvelopePayload,
} from "@checkout-demo/shared";

/**
 * Par de chaves do envelope do cartão (decisão 9 da spec). Gerado na subida
 * da API e só em memória: não há segredo para guardar, e uma chave vazada
 * deixa de valer na próxima subida. O custo é que um checkout aberto antes
 * de a API reiniciar precisa recarregar a chave (o envelope diz qual usou).
 * Com mais de uma instância, a chave teria de ser compartilhada.
 *
 * Isso tira o número do cartão de logs, proxies e ferramentas no caminho até
 * a API, mas a API ainda vê o cartão em memória para tokenizar no Asaas: não
 * reduz o escopo de PCI DSS.
 */
export class CardEncryption {
  readonly keyId: string;
  private readonly privateKey: KeyObject;
  private readonly publicJwk: CardEncryptionKey["jwk"];

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", {
      modulusLength: 2048,
    });
    this.keyId = randomUUID().slice(0, 8);
    this.privateKey = privateKey;
    const jwk = publicKey.export({ format: "jwk" });
    this.publicJwk = { kty: "RSA", n: jwk.n!, e: jwk.e! };
  }

  publicKey(): CardEncryptionKey {
    return { keyId: this.keyId, jwk: this.publicJwk };
  }

  /**
   * Decifra o envelope. `null` se não for um envelope, se foi cifrado com a
   * chave de outra subida ou se o conteúdo não for um cartão: para o
   * domínio, um cartão recusado (o comprador recarrega e tenta de novo).
   */
  decrypt(token: string): CardEnvelopePayload | null {
    const envelope = parseCardEnvelopeToken(token);
    if (!envelope || envelope.keyId !== this.keyId) return null;
    try {
      const plain = privateDecrypt(
        {
          key: this.privateKey,
          padding: constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: "sha256",
        },
        Buffer.from(envelope.cipher, "base64url"),
      );
      return asCard(JSON.parse(plain.toString("utf8")));
    } catch {
      return null;
    }
  }
}

function asCard(value: unknown): CardEnvelopePayload | null {
  if (!value || typeof value !== "object") return null;
  const card = value as Record<string, unknown>;
  const ok =
    typeof card.number === "string" &&
    /^\d{13,19}$/.test(card.number) &&
    typeof card.holderName === "string" &&
    card.holderName.trim().length >= 2 &&
    typeof card.expiryMonth === "string" &&
    /^(0[1-9]|1[0-2])$/.test(card.expiryMonth) &&
    typeof card.expiryYear === "string" &&
    /^\d{4}$/.test(card.expiryYear) &&
    typeof card.ccv === "string" &&
    /^\d{3,4}$/.test(card.ccv);
  return ok ? (card as unknown as CardEnvelopePayload) : null;
}
