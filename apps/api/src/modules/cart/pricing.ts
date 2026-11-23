import {
  add,
  allocate,
  cents,
  percentage,
  splitCommission,
  subtract,
  ZERO,
} from "@checkout-demo/shared";
import type { Cents } from "@checkout-demo/shared";
import type { CouponType } from "../coupons/coupon-rules";

/** O pacote de um vendedor, já com o frete escolhido. */
export interface SellerPackage {
  sellerId: string;
  /** Comissão da plataforma em pontos-base, sobre os produtos. */
  commissionBps: number;
  itemsCents: Cents;
  shippingCents: Cents;
}

export interface CouponEffect {
  type: CouponType;
  percentageBps: number | null;
  amountCents: number | null;
  maxDiscountCents: number | null;
  /** Nulo: a plataforma banca. Preenchido: a loja banca. */
  sponsorSellerId: string | null;
}

export interface PricedPackage extends SellerPackage {
  /** Parte do desconto do cupom que cai neste subpedido. */
  discountCents: Cents;
  platformCents: Cents;
  sellerCents: Cents;
  /** O que o comprador paga por este subpedido (= plataforma + vendedor). */
  totalCents: Cents;
}

export interface PricedCart {
  packages: PricedPackage[];
  itemsCents: Cents;
  shippingCents: Cents;
  discountCents: Cents;
  totalCents: Cents;
}

/**
 * Preço e split de cada subpedido. Por vendedor:
 *
 *   vendedor   = produtos − comissão + frete − desconto (se a loja banca)
 *   plataforma = comissão − desconto (se a plataforma banca)
 *
 * A comissão incide sobre os produtos, antes do desconto, e o frete é todo do
 * vendedor, que envia o pacote. Quem banca o desconto não paga mais do que
 * recebe no pedido: o cupom da plataforma vai até a soma das comissões e o
 * da loja até a parte do vendedor. Subsidiar além disso exigiria uma
 * transferência da plataforma para o vendedor, fora do split da cobrança.
 */
export function priceCart(
  packages: readonly SellerPackage[],
  coupon: CouponEffect | null,
): PricedCart {
  const base = packages.map((pkg) => {
    const { platform, seller } = splitCommission(
      pkg.itemsCents,
      pkg.commissionBps,
    );
    return { pkg, platform, seller: add(seller, pkg.shippingCents) };
  });

  const discounts = coupon
    ? discountPerPackage(base, coupon)
    : base.map(() => ZERO);

  const priced = base.map(({ pkg, platform, seller }, index) => {
    const discount = discounts[index]!;
    const sponsoredBySeller = coupon?.sponsorSellerId === pkg.sellerId;
    const platformCents = sponsoredBySeller
      ? platform
      : subtract(platform, discount);
    const sellerCents = sponsoredBySeller ? subtract(seller, discount) : seller;
    return {
      ...pkg,
      discountCents: discount,
      platformCents,
      sellerCents,
      totalCents: add(platformCents, sellerCents),
    };
  });

  const sum = (pick: (pkg: PricedPackage) => Cents) =>
    add(ZERO, ...priced.map(pick));
  return {
    packages: priced,
    itemsCents: sum((pkg) => pkg.itemsCents),
    shippingCents: sum((pkg) => pkg.shippingCents),
    discountCents: sum((pkg) => pkg.discountCents),
    totalCents: sum((pkg) => pkg.totalCents),
  };
}

function discountPerPackage(
  base: { pkg: SellerPackage; platform: Cents; seller: Cents }[],
  coupon: CouponEffect,
): Cents[] {
  const eligible = base.filter(
    ({ pkg }) =>
      coupon.sponsorSellerId === null ||
      pkg.sellerId === coupon.sponsorSellerId,
  );
  const eligibleItems = add(ZERO, ...eligible.map(({ pkg }) => pkg.itemsCents));
  const eligibleShipping = add(
    ZERO,
    ...eligible.map(({ pkg }) => pkg.shippingCents),
  );

  let discount: Cents;
  switch (coupon.type) {
    case "percentage": {
      const raw = percentage(eligibleItems, coupon.percentageBps ?? 0);
      discount =
        coupon.maxDiscountCents === null
          ? raw
          : cents(Math.min(raw, coupon.maxDiscountCents));
      break;
    }
    case "fixed":
      discount = cents(Math.min(coupon.amountCents ?? 0, eligibleItems));
      break;
    case "free_shipping":
      discount = eligibleShipping;
      break;
  }

  if (coupon.sponsorSellerId === null) {
    // Plataforma: limitado às comissões e repartido na proporção delas, para
    // nenhum subpedido ficar com a parte da plataforma negativa.
    const commissions = base.map(({ platform }) => platform);
    const capped = cents(
      Math.min(
        discount,
        commissions.reduce((total, value) => total + value, 0),
      ),
    );
    return capped === 0 ? base.map(() => ZERO) : allocate(capped, commissions);
  }

  return base.map(({ pkg, seller }) =>
    pkg.sellerId === coupon.sponsorSellerId
      ? cents(Math.min(discount, seller))
      : ZERO,
  );
}
