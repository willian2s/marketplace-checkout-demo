import { add, allocate, cents, subtract } from "@checkout-demo/shared";
import type { Cents } from "@checkout-demo/shared";

/** O que um subpedido recebeu no split e quanto já foi reservado para estorno. */
export interface RefundableSubOrder {
  platformCents: number;
  sellerCents: number;
  refundedPlatformCents: number;
  refundedSellerCents: number;
}

export interface RefundShare {
  amount: Cents;
  platform: Cents;
  seller: Cents;
}

/** Estorno maior que o saldo, ou nada a estornar. */
export class RefundLimitError extends Error {
  override readonly name = "RefundLimitError";
}

export function remainingOf(subOrder: RefundableSubOrder): {
  platform: Cents;
  seller: Cents;
  total: Cents;
} {
  const platform = subtract(
    cents(subOrder.platformCents),
    cents(subOrder.refundedPlatformCents),
  );
  const seller = subtract(
    cents(subOrder.sellerCents),
    cents(subOrder.refundedSellerCents),
  );
  return { platform, seller, total: add(platform, seller) };
}

/**
 * Divide o estorno de um subpedido entre plataforma e vendedor na mesma
 * proporção do split. A proporção é a do saldo ainda não estornado, então o
 * último estorno zera as duas partes sem sobrar nem faltar centavo.
 */
export function allocateRefund(
  subOrder: RefundableSubOrder,
  amount: Cents,
): RefundShare {
  const remaining = remainingOf(subOrder);
  if (amount <= 0 || amount > remaining.total) {
    throw new RefundLimitError(
      `Estorno de ${amount} fora do saldo de ${remaining.total}`,
    );
  }
  const [platform, seller] = allocate(amount, [
    remaining.platform,
    remaining.seller,
  ]) as [Cents, Cents];
  return { amount, platform, seller };
}
