import type { Env } from "../../config/env";
import type { GatewayName } from "../../payments/gateway.port";

/** Recebedor da plataforma em cada gateway. */
export function platformRecipientFor(env: Env, gateway: GatewayName): string {
  switch (gateway) {
    case "fake":
      return env.FAKE_PLATFORM_RECIPIENT_ID;
    case "pagarme":
      throw new Error("Recebedor da plataforma na Pagar.me entra na 027-07");
  }
}

/** Recebedor do vendedor em cada gateway. */
export function sellerRecipientFor(
  seller: { id: string; fakeRecipientId: string | null },
  gateway: GatewayName,
): string {
  const recipientId = gateway === "fake" ? seller.fakeRecipientId : null;
  if (!recipientId)
    throw new Error(
      `Vendedor ${seller.id} sem recebedor no gateway ${gateway}`,
    );
  return recipientId;
}
