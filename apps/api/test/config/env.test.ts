import { describe, expect, it } from "vitest";
import { parseEnv } from "../../src/config/env";

const VALID = {
  DATABASE_URL: "postgresql://checkout:checkout@localhost:5432/checkout",
  FAKE_GATEWAY_WEBHOOK_SECRET: "x".repeat(32),
  JOBS_SECRET: "y".repeat(32),
};

describe("parseEnv", () => {
  it("aplica os padrões", () => {
    expect(parseEnv(VALID)).toMatchObject({
      PORT: 3001,
      PAYMENT_GATEWAY: "fake",
    });
  });

  it("falha na subida dizendo qual variável está errada", () => {
    expect(() => parseEnv({ ...VALID, DATABASE_URL: undefined })).toThrow(
      /DATABASE_URL/,
    );
    expect(() =>
      parseEnv({ ...VALID, FAKE_GATEWAY_WEBHOOK_SECRET: "curto" }),
    ).toThrow(/FAKE_GATEWAY_WEBHOOK_SECRET/);
    expect(() => parseEnv({ ...VALID, PAYMENT_GATEWAY: "pagarme" })).toThrow(
      /PAYMENT_GATEWAY/,
    );
  });

  it("com o Asaas, exige chave do sandbox, token do webhook e comprador de teste", () => {
    expect(() => parseEnv({ ...VALID, PAYMENT_GATEWAY: "asaas" })).toThrow(
      /ASAAS_API_KEY[\s\S]*ASAAS_WEBHOOK_TOKEN[\s\S]*ASAAS_DEMO_BUYER_CPF/,
    );
    const asaas = {
      ...VALID,
      PAYMENT_GATEWAY: "asaas",
      ASAAS_API_KEY: "$aact_hmlg_chave_de_teste",
      ASAAS_WEBHOOK_TOKEN: "token-do-webhook-com-32-caracteres!",
      ASAAS_DEMO_BUYER_CPF: "12345678909",
    };
    // Chave de produção nunca: a demonstração só fala com o sandbox.
    expect(() =>
      parseEnv({ ...asaas, ASAAS_API_KEY: "$aact_prod_nunca" }),
    ).toThrow(/sandbox/);
    expect(parseEnv(asaas)).toMatchObject({
      PAYMENT_GATEWAY: "asaas",
      ASAAS_API_URL: "https://api-sandbox.asaas.com/v3",
    });
    // Vazio no .env conta como ausente.
    expect(parseEnv({ ...VALID, ASAAS_API_KEY: "" })).toMatchObject({
      ASAAS_API_KEY: undefined,
    });
  });

  it("modo do gateway falso: reserva e captura por padrão", () => {
    expect(parseEnv(VALID).FAKE_GATEWAY_CAPTURE).toBe("deferred");
    expect(
      parseEnv({ ...VALID, FAKE_GATEWAY_CAPTURE: "immediate" })
        .FAKE_GATEWAY_CAPTURE,
    ).toBe("immediate");
  });
});
