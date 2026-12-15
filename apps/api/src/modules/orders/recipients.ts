import type { Env } from "../../config/env";
import type { GatewayName } from "../../payments/gateway.port";
import { ASAAS_PLATFORM_RECIPIENT } from "../../payments/gateways/asaas/asaas-gateway";

/** Recebedor da plataforma em cada gateway. */
export function platformRecipientFor(env: Env, gateway: GatewayName): string {
  switch (gateway) {
    case "fake":
      return env.FAKE_PLATFORM_RECIPIENT_ID;
    case "asaas":
      return ASAAS_PLATFORM_RECIPIENT;
  }
}

/** Recebedor do vendedor em cada gateway (no Asaas, a carteira da subconta). */
export function sellerRecipientFor(
  seller: {
    id: string;
    fakeRecipientId: string | null;
    asaasWalletId: string | null;
  },
  gateway: GatewayName,
): string {
  const recipientId =
    gateway === "fake" ? seller.fakeRecipientId : seller.asaasWalletId;
  if (!recipientId)
    throw new Error(
      `Vendedor ${seller.id} sem recebedor no gateway ${gateway}`,
    );
  return recipientId;
}
