/**
 * Envelope do cartão cifrado no navegador (gateway sem tokenização no
 * navegador, como o Asaas). O checkout cifra estes campos com a chave
 * pública da API (RSA-OAEP com SHA-256, Web Crypto); só a API decifra, em
 * memória, para tokenizar no provedor. O formato fica aqui para os dois
 * lados não divergirem.
 */
export interface CardEnvelopePayload {
  number: string;
  holderName: string;
  /** Dois dígitos, `01` a `12`. */
  expiryMonth: string;
  /** Quatro dígitos. */
  expiryYear: string;
  ccv: string;
}

/** Chave pública que a API publica em `GET /checkout/config`. */
export interface CardEncryptionKey {
  /** Muda a cada subida da API: o envelope diz com qual chave foi cifrado. */
  keyId: string;
  /** Chave pública RSA em JWK (só módulo e expoente). */
  jwk: { kty: "RSA"; n: string; e: string };
}

const PREFIX = "enc1";

/**
 * Tamanho máximo do `cardToken` aceito no pedido: cabe o envelope (RSA 2048
 * dá 256 bytes, 342 caracteres em base64url, mais o prefixo e o id da chave)
 * e os tokens do gateway falso.
 */
export const CARD_TOKEN_MAX_LENGTH = 512;

/** Token do envelope: `enc1.<keyId>.<cifra em base64url>`. */
export function cardEnvelopeToken(keyId: string, cipher: string): string {
  return `${PREFIX}.${keyId}.${cipher}`;
}

/** Partes de um token de envelope, ou `null` se não for um. */
export function parseCardEnvelopeToken(
  token: string,
): { keyId: string; cipher: string } | null {
  const [prefix, keyId, cipher, ...rest] = token.split(".");
  if (prefix !== PREFIX || !keyId || !cipher || rest.length > 0) return null;
  return { keyId, cipher };
}

/**
 * Cartões do sandbox do Asaas, conferidos em 2026-12-15. Qualquer cartão
 * válido é aprovado; estes dois são recusados. Nenhum é um cartão real.
 */
export const ASAAS_SANDBOX_TEST_CARDS: readonly {
  number: string;
  label: string;
}[] = [
  { number: "5162306219378829", label: "Aprovado (sandbox do Asaas)" },
  {
    number: "5184019740373151",
    label: "Recusado pelo emissor (sandbox do Asaas)",
  },
];
