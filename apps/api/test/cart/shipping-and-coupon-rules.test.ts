import { cents } from "@checkout-demo/shared";
import { describe, expect, it } from "vitest";
import type { BusinessRuleError } from "../../src/common/business-rule.error";
import {
  assertCouponApplies,
  normalizeCouponCode,
} from "../../src/modules/coupons/coupon-rules";
import type { CouponRule } from "../../src/modules/coupons/coupon-rules";
import {
  normalizeZipCode,
  quotePackage,
} from "../../src/modules/shipping/shipping-rates";

const RATES = [
  { service: "economy", maxWeightGrams: 500, priceCents: 1_490, days: 4 },
  { service: "economy", maxWeightGrams: 2_000, priceCents: 2_290, days: 4 },
  { service: "express", maxWeightGrams: 500, priceCents: 2_682, days: 2 },
].map((rate) => ({
  service: rate.service,
  zipStart: "01000000",
  zipEnd: "39999999",
  maxWeightGrams: rate.maxWeightGrams,
  priceCents: rate.priceCents,
  deliveryDays: rate.days,
}));

describe("quotePackage", () => {
  const pkg = {
    zipCode: "01310100",
    weightGrams: 400,
    itemsCents: cents(8_990),
    freeShippingThresholdCents: 15_000,
  };

  it("usa a menor faixa de peso que comporta o pacote, por modalidade", () => {
    expect(quotePackage(RATES, pkg)).toEqual([
      { service: "economy", priceCents: 1_490, deliveryDays: 4, free: false },
      { service: "express", priceCents: 2_682, deliveryDays: 2, free: false },
    ]);
    expect(quotePackage(RATES, { ...pkg, weightGrams: 1_200 })).toEqual([
      { service: "economy", priceCents: 2_290, deliveryDays: 4, free: false },
    ]);
  });

  it("CEP fora das faixas ou pacote pesado demais não tem opção", () => {
    expect(quotePackage(RATES, { ...pkg, zipCode: "90010000" })).toEqual([]);
    expect(quotePackage(RATES, { ...pkg, weightGrams: 9_000 })).toEqual([]);
  });

  it("frete grátis do vendedor a partir do valor mínimo dele", () => {
    const options = quotePackage(RATES, { ...pkg, itemsCents: cents(15_000) });
    expect(options.every((option) => option.free)).toBe(true);
    expect(options.map((option) => option.priceCents)).toEqual([0, 0]);
    expect(
      quotePackage(RATES, { ...pkg, freeShippingThresholdCents: null })[0]!
        .free,
    ).toBe(false);
  });

  it("normaliza o CEP", () => {
    expect(normalizeZipCode("01310-100")).toBe("01310100");
    expect(normalizeZipCode("1310-100")).toBeNull();
  });
});

describe("assertCouponApplies", () => {
  const now = new Date("2026-11-23T12:00:00Z");
  const base: CouponRule = {
    code: "TESTE",
    type: "percentage",
    percentageBps: 1_000,
    amountCents: null,
    maxDiscountCents: null,
    minItemsCents: 10_000,
    startsAt: null,
    endsAt: null,
    sellerId: null,
  };
  const cart = new Map([
    ["seller-aurora", 8_990],
    ["seller-ipe", 6_490],
  ]);

  function codeOf(fn: () => void): string | undefined {
    try {
      fn();
      return undefined;
    } catch (error) {
      return (error as BusinessRuleError).code;
    }
  }

  it("cupom da plataforma conta os itens do pedido todo", () => {
    expect(codeOf(() => assertCouponApplies(base, cart, now))).toBeUndefined();
  });

  it("cupom da loja conta só os itens dela e exige a loja no carrinho", () => {
    expect(
      codeOf(() =>
        assertCouponApplies({ ...base, sellerId: "seller-aurora" }, cart, now),
      ),
    ).toBe("coupon_min_not_reached");
    expect(
      codeOf(() =>
        assertCouponApplies(
          { ...base, sellerId: "seller-rio-doce" },
          cart,
          now,
        ),
      ),
    ).toBe("coupon_not_eligible");
  });

  it("confere a validade", () => {
    expect(
      codeOf(() =>
        assertCouponApplies(
          { ...base, startsAt: new Date("2026-12-01T00:00:00Z") },
          cart,
          now,
        ),
      ),
    ).toBe("coupon_not_started");
    expect(
      codeOf(() =>
        assertCouponApplies(
          { ...base, endsAt: new Date("2026-11-23T12:00:00Z") },
          cart,
          now,
        ),
      ),
    ).toBe("coupon_expired");
  });

  it("normaliza o código digitado", () => {
    expect(normalizeCouponCode("  bemvindo10 ")).toBe("BEMVINDO10");
  });
});
