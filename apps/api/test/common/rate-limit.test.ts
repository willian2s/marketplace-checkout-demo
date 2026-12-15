import { describe, expect, it } from "vitest";
import {
  FixedWindowCounter,
  rateLimitGroup,
} from "../../src/common/rate-limit";

describe("rateLimitGroup", () => {
  it("separa criar pedido, outras escritas e leituras", () => {
    expect(rateLimitGroup("POST", "/orders")).toBe("orders");
    expect(rateLimitGroup("POST", "/cart/quote")).toBe("write");
    expect(
      rateLimitGroup("POST", "/sellers/seller-aurora/sub-orders/x/accept"),
    ).toBe("write");
    expect(rateLimitGroup("GET", "/orders/abc")).toBe("read");
    expect(rateLimitGroup("GET", "/catalog")).toBe("read");
  });

  it("deixa de fora health, webhooks, tarefas internas e preflight", () => {
    expect(rateLimitGroup("GET", "/health")).toBeNull();
    expect(rateLimitGroup("POST", "/webhooks/fake")).toBeNull();
    expect(rateLimitGroup("POST", "/internal/jobs/cleanup")).toBeNull();
    expect(rateLimitGroup("OPTIONS", "/orders")).toBeNull();
  });
});

describe("FixedWindowCounter", () => {
  it("bloqueia depois do limite e libera na janela seguinte", () => {
    let now = 0;
    const counter = new FixedWindowCounter(() => now);
    for (let i = 0; i < 3; i++) {
      expect(counter.hit("ip", 3).allowed).toBe(true);
    }
    now = 45_000;
    expect(counter.hit("ip", 3)).toEqual({ allowed: false, retryAfter: 15 });
    expect(counter.hit("outro-ip", 3).allowed).toBe(true);
    now = 60_000;
    expect(counter.hit("ip", 3).allowed).toBe(true);
  });
});
