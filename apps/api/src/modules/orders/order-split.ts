import { add, cents, ZERO } from "@checkout-demo/shared";
import type { Cents } from "@checkout-demo/shared";
import type { SplitRule } from "../../payments/gateway.port";

export interface SubOrderShare {
  sellerRecipientId: string;
  platformCents: Cents;
  sellerCents: Cents;
}

/**
 * Split de uma cobrança: a plataforma recebe a soma das comissões e responde
 * por chargeback e taxas; cada vendedor recebe a parte dele. Vendedor com
 * parte zero fica fora (o gateway não aceita regra de valor zero).
 */
export function buildSplit(
  platformRecipientId: string,
  shares: readonly SubOrderShare[],
): SplitRule[] {
  const platformAmount = add(
    ZERO,
    ...shares.map((share) => share.platformCents),
  );
  const bySeller = new Map<string, Cents>();
  for (const share of shares) {
    bySeller.set(
      share.sellerRecipientId,
      add(bySeller.get(share.sellerRecipientId) ?? ZERO, share.sellerCents),
    );
  }

  return [
    {
      recipientId: platformRecipientId,
      amount: platformAmount,
      liable: true,
      chargeProcessingFee: true,
    },
    ...[...bySeller.entries()]
      .filter(([, amount]) => amount > 0)
      .map(([recipientId, amount]) => ({
        recipientId,
        amount: cents(amount),
        liable: false,
        chargeProcessingFee: false,
      })),
  ];
}

export function totalOf(shares: readonly SubOrderShare[]): Cents {
  return add(
    ZERO,
    ...shares.map((share) => add(share.platformCents, share.sellerCents)),
  );
}
