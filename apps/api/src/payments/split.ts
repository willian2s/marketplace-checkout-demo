import type { Cents } from "@checkout-demo/shared";
import type { SplitRule } from "./gateway.port";
import { GatewayInvalidOperationError } from "./gateway.errors";

/** Regras que todo split precisa cumprir, em qualquer gateway. */
export function assertValidSplit(
  amount: Cents,
  split: readonly SplitRule[],
): void {
  if (split.length === 0) {
    throw new GatewayInvalidOperationError("Split sem recebedores");
  }
  const total = split.reduce((sum, rule) => sum + rule.amount, 0);
  if (total !== amount) {
    throw new GatewayInvalidOperationError(
      `Soma do split (${total}) diferente do valor (${amount})`,
    );
  }
  if (split.filter((rule) => rule.liable).length !== 1) {
    throw new GatewayInvalidOperationError(
      "Exatamente um recebedor responde por chargeback",
    );
  }
  if (split.filter((rule) => rule.chargeProcessingFee).length !== 1) {
    throw new GatewayInvalidOperationError(
      "Exatamente um recebedor paga a taxa",
    );
  }
  const ids = split.map((rule) => rule.recipientId);
  if (new Set(ids).size !== ids.length) {
    throw new GatewayInvalidOperationError("Recebedor repetido no split");
  }
}
