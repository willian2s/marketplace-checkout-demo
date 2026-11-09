import { cents } from "@checkout-demo/shared";
import { describe, expect, it } from "vitest";
import { buildSplit, totalOf } from "../../src/modules/orders/order-split";
import { assertValidSplit } from "../../src/payments/split";

describe("buildSplit", () => {
  const shares = [
    {
      sellerRecipientId: "rp_a",
      platformCents: cents(1_079),
      sellerCents: cents(7_911),
    },
    {
      sellerRecipientId: "rp_b",
      platformCents: cents(974),
      sellerCents: cents(5_516),
    },
  ];

  it("plataforma soma as comissões e responde por chargeback e taxas", () => {
    expect(buildSplit("rp_platform", shares)).toEqual([
      {
        recipientId: "rp_platform",
        amount: 2_053,
        liable: true,
        chargeProcessingFee: true,
      },
      {
        recipientId: "rp_a",
        amount: 7_911,
        liable: false,
        chargeProcessingFee: false,
      },
      {
        recipientId: "rp_b",
        amount: 5_516,
        liable: false,
        chargeProcessingFee: false,
      },
    ]);
  });

  it("a soma do split é o total e passa na validação do gateway", () => {
    const total = totalOf(shares);
    expect(total).toBe(15_480);
    expect(() =>
      assertValidSplit(total, buildSplit("rp_platform", shares)),
    ).not.toThrow();
  });

  it("junta subpedidos do mesmo vendedor e tira partes zeradas", () => {
    const split = buildSplit("rp_platform", [
      {
        sellerRecipientId: "rp_a",
        platformCents: cents(10),
        sellerCents: cents(90),
      },
      {
        sellerRecipientId: "rp_a",
        platformCents: cents(10),
        sellerCents: cents(90),
      },
      {
        sellerRecipientId: "rp_b",
        platformCents: cents(5),
        sellerCents: cents(0),
      },
    ]);
    expect(split.map((rule) => [rule.recipientId, rule.amount])).toEqual([
      ["rp_platform", 25],
      ["rp_a", 180],
    ]);
  });
});
