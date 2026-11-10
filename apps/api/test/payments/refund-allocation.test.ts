import { cents } from "@checkout-demo/shared";
import { describe, expect, it } from "vitest";
import {
  allocateRefund,
  RefundLimitError,
  remainingOf,
} from "../../src/modules/payments/refund-allocation";

// Camiseta de R$ 89,90 com comissão de 12%: plataforma 10,79 e vendedor 79,11.
const CAMISETA = {
  platformCents: 1_079,
  sellerCents: 7_911,
  refundedPlatformCents: 0,
  refundedSellerCents: 0,
};

describe("allocateRefund", () => {
  it("divide o estorno na proporção do split", () => {
    expect(allocateRefund(CAMISETA, cents(1_000))).toEqual({
      amount: 1_000,
      platform: 120,
      seller: 880,
    });
  });

  it("estorno total devolve exatamente o que cada um recebeu", () => {
    expect(allocateRefund(CAMISETA, cents(8_990))).toEqual({
      amount: 8_990,
      platform: 1_079,
      seller: 7_911,
    });
  });

  it("estornos parciais somados nunca passam do que cada um recebeu", () => {
    let subOrder = { ...CAMISETA };
    const shares = [];
    for (const amount of [333, 333, 333, 7_991]) {
      const share = allocateRefund(subOrder, cents(amount));
      shares.push(share);
      subOrder = {
        ...subOrder,
        refundedPlatformCents: subOrder.refundedPlatformCents + share.platform,
        refundedSellerCents: subOrder.refundedSellerCents + share.seller,
      };
    }
    expect(subOrder.refundedPlatformCents).toBe(1_079);
    expect(subOrder.refundedSellerCents).toBe(7_911);
    expect(remainingOf(subOrder).total).toBe(0);
    for (const share of shares) {
      expect(share.platform + share.seller).toBe(share.amount);
    }
  });

  it("recusa estorno acima do saldo, zero ou sem saldo", () => {
    expect(() => allocateRefund(CAMISETA, cents(8_991))).toThrow(
      RefundLimitError,
    );
    expect(() => allocateRefund(CAMISETA, cents(0))).toThrow(RefundLimitError);
    const refunded = {
      ...CAMISETA,
      refundedPlatformCents: 1_079,
      refundedSellerCents: 7_911,
    };
    expect(() => allocateRefund(refunded, cents(1))).toThrow(RefundLimitError);
  });

  it("vendedor sem parte (comissão de 100%): tudo sai da plataforma", () => {
    const allPlatform = { ...CAMISETA, platformCents: 8_990, sellerCents: 0 };
    expect(allocateRefund(allPlatform, cents(500))).toEqual({
      amount: 500,
      platform: 500,
      seller: 0,
    });
  });
});
