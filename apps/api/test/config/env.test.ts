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
    expect(() => parseEnv({ ...VALID, PAYMENT_GATEWAY: "stripe" })).toThrow(
      /PAYMENT_GATEWAY/,
    );
  });
});
