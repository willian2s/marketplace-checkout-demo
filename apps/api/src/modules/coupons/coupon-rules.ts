import { BusinessRuleError } from "../../common/business-rule.error";

/**
 * Regras do cupom que não dependem do banco: validade, valor mínimo e se o
 * carrinho tem itens elegíveis. Os limites de uso (total e por comprador) são
 * conferidos na reserva, dentro da transação do pedido (`coupon-db.ts`).
 */
export const COUPON_TYPES = ["percentage", "fixed", "free_shipping"] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export interface CouponRule {
  code: string;
  type: string;
  percentageBps: number | null;
  amountCents: number | null;
  maxDiscountCents: number | null;
  minItemsCents: number;
  startsAt: Date | null;
  endsAt: Date | null;
  /** Nulo: bancado pela plataforma. Preenchido: cupom de loja. */
  sellerId: string | null;
}

/** Código como o comprador digitou, sem espaços e em maiúsculas. */
export function normalizeCouponCode(code: string): string {
  return code.trim().toUpperCase();
}

export function couponNotFound(): BusinessRuleError {
  return new BusinessRuleError(422, "coupon_not_found", "Cupom não encontrado");
}

/**
 * Confere validade, loja e valor mínimo. `itemsBySeller` é o valor dos
 * produtos de cada vendedor no carrinho; o mínimo do cupom de loja conta só
 * os itens daquela loja.
 */
export function assertCouponApplies(
  coupon: CouponRule,
  itemsBySeller: ReadonlyMap<string, number>,
  now: Date,
): void {
  if (coupon.startsAt && now < coupon.startsAt) {
    throw new BusinessRuleError(
      422,
      "coupon_not_started",
      "Cupom ainda não está valendo",
    );
  }
  if (coupon.endsAt && now >= coupon.endsAt) {
    throw new BusinessRuleError(422, "coupon_expired", "Cupom vencido");
  }

  let eligibleItems = 0;
  if (coupon.sellerId === null) {
    for (const value of itemsBySeller.values()) eligibleItems += value;
  } else {
    const sellerItems = itemsBySeller.get(coupon.sellerId);
    if (sellerItems === undefined) {
      throw new BusinessRuleError(
        422,
        "coupon_not_eligible",
        "Cupom da loja não vale para os itens do carrinho",
      );
    }
    eligibleItems = sellerItems;
  }

  if (eligibleItems < coupon.minItemsCents) {
    throw new BusinessRuleError(
      422,
      "coupon_min_not_reached",
      "Valor mínimo do cupom não atingido",
    );
  }
}

export function noDiscountError(): BusinessRuleError {
  return new BusinessRuleError(
    422,
    "coupon_no_discount",
    "Cupom não dá desconto neste carrinho",
  );
}
