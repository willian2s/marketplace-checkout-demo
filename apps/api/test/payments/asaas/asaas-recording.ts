import type { FetchFn } from "../../../src/payments/gateways/asaas/asaas-http";

/**
 * Gravação e reprodução das chamadas ao Asaas, para o teste de contrato
 * rodar sem rede e sem chave: `npm run asaas:record` grava as respostas do
 * sandbox passando pelo próprio adaptador, e os testes reproduzem.
 */

export interface AsaasInteraction {
  method: string;
  /** Caminho com a query, sem a URL base, ex.: `/payments?externalReference=x`. */
  path: string;
  body: unknown;
  status: number;
  response: unknown;
}

export interface AsaasFixture {
  scenario: string;
  /** Hora da gravação: o teste usa como "agora" (vencimento da cobrança). */
  recordedAt: string;
  /** Chaves de idempotência usadas em cada passo. */
  keys: Record<string, string>;
  /** Ids externos escolhidos na gravação (carteira do vendedor). */
  ids: Record<string, string>;
  interactions: AsaasInteraction[];
}

/**
 * Campos que não vão para o repositório: dados do titular e do cartão,
 * chaves, contatos e o Pix copia e cola (traz o nome da conta).
 */
const REDACTED = new Set([
  "creditCard",
  "creditCardHolderInfo",
  "creditCardToken",
  "cpfCnpj",
  "email",
  "loginEmail",
  "phone",
  "mobilePhone",
  "birthDate",
  "apiKey",
  "accessToken",
  "payload",
  "encodedImage",
  "transactionReceiptUrl",
  "invoiceUrl",
  "bankSlipUrl",
]);

export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        REDACTED.has(key) && inner !== null ? "redacted" : redact(inner),
      ]),
    );
  }
  return value;
}

function pathOf(url: string): string {
  const parsed = new URL(url);
  // Sem o prefixo da versão (`/v3`), que vem da URL base.
  return `${parsed.pathname.replace(/^\/v3/, "")}${decodeURIComponent(parsed.search)}`;
}

function bodyOf(init: RequestInit | undefined): unknown {
  return typeof init?.body === "string" ? JSON.parse(init.body) : null;
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

/** Faz as chamadas de verdade e anota cada uma, já sem dados sensíveis. */
export function recordingFetch(sink: AsaasInteraction[]): FetchFn {
  return async (input, init) => {
    const url = urlOf(input);
    const response = await fetch(url, init);
    const text = await response.text();
    sink.push({
      method: init?.method ?? "GET",
      path: pathOf(url),
      body: redact(bodyOf(init)),
      status: response.status,
      response: redact(text ? JSON.parse(text) : null),
    });
    return new Response(text, {
      status: response.status,
      headers: response.headers,
    });
  };
}

/**
 * Reproduz as interações na ordem gravada. Falha se o adaptador fizer outra
 * chamada ou mandar outro corpo (comparado já sem os dados sensíveis): é
 * isso que o teste de contrato verifica.
 */
export function replayFetch(fixture: AsaasFixture): {
  fetch: FetchFn;
  remaining: () => number;
} {
  const pending = [...fixture.interactions];
  const replay: FetchFn = async (input, init) => {
    const actual = {
      method: init?.method ?? "GET",
      path: pathOf(urlOf(input)),
      body: redact(bodyOf(init)),
    };
    const expected = pending.shift();
    if (!expected) {
      throw new Error(
        `Chamada não gravada em ${fixture.scenario}: ${actual.method} ${actual.path}`,
      );
    }
    const same =
      expected.method === actual.method &&
      expected.path === actual.path &&
      JSON.stringify(expected.body) === JSON.stringify(actual.body);
    if (!same) {
      throw new Error(
        `Chamada diferente da gravada em ${fixture.scenario}:\n` +
          `esperada ${JSON.stringify({ ...expected, response: undefined })}\n` +
          `recebida ${JSON.stringify(actual)}`,
      );
    }
    return new Response(JSON.stringify(expected.response), {
      status: expected.status,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetch: replay, remaining: () => pending.length };
}
