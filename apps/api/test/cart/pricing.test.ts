import { cents } from "@checkout-demo/shared";
import { describe, expect, it } from "vitest";
import { priceCart } from "../../src/modules/cart/pricing";
import type {
  CouponEffect,
  PricedCart,
  SellerPackage,
} from "../../src/modules/cart/pricing";

// Camiseta (R$ 89,90) da Aurora, comissão 12%, e caneca (R$ 64,90) da Casa
// Ipê, comissão 15%, cada pacote com R$ 14,90 de frete.
const AURORA: SellerPackage = {
  sellerId: "seller-aurora",
  commissionBps: 1_200,
  itemsCents: cents(8_990),
  shippingCents: cents(1_490),
};
const IPE: SellerPackage = {
  sellerId: "seller-ipe",
  commissionBps: 1_500,
  itemsCents: cents(6_490),
  shippingCents: cents(1_490),
};

function coupon(effect: Partial<CouponEffect>): CouponEffect {
  return {
    type: "percentage",
    percentageBps: null,
    amountCents: null,
    maxDiscountCents: null,
    sponsorSellerId: null,
    ...effect,
  };
}

/** A soma das partes do split é sempre o que o comprador paga. */
function expectBalanced(cart: PricedCart) {
  for (const pkg of cart.packages) {
    expect(pkg.platformCents + pkg.sellerCents).toBe(pkg.totalCents);
    expect(pkg.totalCents).toBe(
      pkg.itemsCents + pkg.shippingCents - pkg.discountCents,
    );
  }
  expect(cart.totalCents).toBe(
    cart.itemsCents + cart.shippingCents - cart.discountCents,
  );
  expect(
    cart.packages.reduce(
      (total, pkg) => total + pkg.platformCents + pkg.sellerCents,
      0,
    ),
  ).toBe(cart.totalCents);
}

describe("priceCart", () => {
  it("sem cupom: comissão sobre os produtos e o frete todo do vendedor", () => {
    const cart = priceCart([AURORA, IPE], null);

    expect(cart.packages).toEqual([
      expect.objectContaining({
        sellerId: "seller-aurora",
        platformCents: 1_079,
        sellerCents: 7_911 + 1_490,
        totalCents: 10_480,
      }),
      expect.objectContaining({
        sellerId: "seller-ipe",
        platformCents: 974,
        sellerCents: 5_516 + 1_490,
        totalCents: 7_980,
      }),
    ]);
    expect(cart.totalCents).toBe(18_460);
    expectBalanced(cart);
  });

  it("cupom da plataforma: o desconto sai da parte dela, na proporção das comissões", () => {
    const cart = priceCart(
      [AURORA, IPE],
      coupon({ percentageBps: 1_000, maxDiscountCents: 3_000 }),
    );

    // 10% de R$ 154,80 = R$ 15,48, repartido 1079:974 entre os subpedidos.
    expect(cart.discountCents).toBe(1_548);
    const [aurora, ipe] = cart.packages;
    expect(aurora).toMatchObject({
      discountCents: 814,
      platformCents: 1_079 - 814,
      sellerCents: 9_401,
    });
    expect(ipe).toMatchObject({
      discountCents: 734,
      platformCents: 974 - 734,
      sellerCents: 7_006,
    });
    expect(cart.totalCents).toBe(18_460 - 1_548);
    expectBalanced(cart);
  });

  it("cupom percentual respeita o teto", () => {
    const cart = priceCart(
      [AURORA, IPE],
      coupon({ percentageBps: 1_000, maxDiscountCents: 500 }),
    );
    expect(cart.discountCents).toBe(500);
    expectBalanced(cart);
  });

  it("cupom da plataforma não passa da soma das comissões", () => {
    const cart = priceCart([AURORA, IPE], coupon({ percentageBps: 5_000 }));

    expect(cart.discountCents).toBe(1_079 + 974);
    expect(cart.packages.map((pkg) => pkg.platformCents)).toEqual([0, 0]);
    expect(cart.packages.map((pkg) => pkg.sellerCents)).toEqual([9_401, 7_006]);
    expectBalanced(cart);
  });

  it("cupom da loja: só o vendedor que banca perde a parte dele", () => {
    const cart = priceCart(
      [AURORA, IPE],
      coupon({
        type: "fixed",
        amountCents: 1_500,
        sponsorSellerId: "seller-aurora",
      }),
    );

    const [aurora, ipe] = cart.packages;
    expect(aurora).toMatchObject({
      discountCents: 1_500,
      platformCents: 1_079,
      sellerCents: 9_401 - 1_500,
    });
    expect(ipe).toMatchObject({
      discountCents: 0,
      platformCents: 974,
      sellerCents: 7_006,
    });
    expect(cart.totalCents).toBe(18_460 - 1_500);
    expectBalanced(cart);
  });

  it("valor fixo da loja não passa do valor dos itens dela", () => {
    const cart = priceCart(
      [AURORA, IPE],
      coupon({
        type: "fixed",
        amountCents: 50_000,
        sponsorSellerId: "seller-aurora",
      }),
    );

    expect(cart.packages[0]).toMatchObject({
      discountCents: 8_990,
      platformCents: 1_079,
      sellerCents: 9_401 - 8_990,
    });
    expectBalanced(cart);
  });

  it("frete grátis da loja zera só o frete dela", () => {
    const cart = priceCart(
      [AURORA, IPE],
      coupon({ type: "free_shipping", sponsorSellerId: "seller-ipe" }),
    );

    expect(cart.packages[1]).toMatchObject({
      discountCents: 1_490,
      platformCents: 974,
      sellerCents: 5_516,
      totalCents: 6_490,
    });
    expect(cart.packages[0]!.discountCents).toBe(0);
    expectBalanced(cart);
  });

  it("frete grátis da plataforma fica limitado às comissões", () => {
    const cart = priceCart([AURORA, IPE], coupon({ type: "free_shipping" }));

    // Frete de R$ 29,80, comissões de R$ 20,53.
    expect(cart.discountCents).toBe(2_053);
    expectBalanced(cart);
  });

  it("sem comissão, o cupom da plataforma não tem de onde sair", () => {
    const cart = priceCart(
      [{ ...AURORA, commissionBps: 0 }],
      coupon({ percentageBps: 1_000 }),
    );
    expect(cart.discountCents).toBe(0);
    expectBalanced(cart);
  });

  it("fecha a conta em centavos com valores quebrados", () => {
    const packages: SellerPackage[] = [
      { ...AURORA, itemsCents: cents(3_333), shippingCents: cents(999) },
      { ...IPE, itemsCents: cents(7_777), shippingCents: cents(1) },
      {
        sellerId: "seller-rio-doce",
        commissionBps: 1_000,
        itemsCents: cents(1_111),
        shippingCents: cents(0),
      },
    ];
    for (const percentageBps of [1, 333, 999, 1_234]) {
      expectBalanced(priceCart(packages, coupon({ percentageBps })));
    }
  });
});
