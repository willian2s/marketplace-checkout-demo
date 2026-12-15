import { describe, expect, it } from "vitest";
import type { Env } from "../../src/config/env";
import { GatewayNotFoundError } from "../../src/payments/gateway.errors";
import type { PaymentGateway } from "../../src/payments/gateway.port";
import { GatewayRegistry } from "../../src/payments/gateway.registry";

const fakeGateway = { name: "fake" } as PaymentGateway;
const asaasGateway = { name: "asaas" } as PaymentGateway;

describe("GatewayRegistry", () => {
  it("pedidos novos usam o gateway configurado; os antigos, o de origem", () => {
    const registry = new GatewayRegistry([fakeGateway, asaasGateway], {
      PAYMENT_GATEWAY: "asaas",
    } as Env);
    expect(registry.forNewOrders()).toBe(asaasGateway);
    expect(registry.forOrigin("fake")).toBe(fakeGateway);
  });

  it("gateway de origem não configurado é erro, nunca troca silenciosa", () => {
    const registry = new GatewayRegistry([fakeGateway], {
      PAYMENT_GATEWAY: "fake",
    } as Env);
    expect(() => registry.forOrigin("asaas")).toThrow(GatewayNotFoundError);
  });
});
