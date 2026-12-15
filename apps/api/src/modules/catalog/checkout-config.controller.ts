import { Controller, Get } from "@nestjs/common";
import type { CardEncryptionKey } from "@checkout-demo/shared";
import { GatewayRegistry } from "../../payments/gateway.registry";
import type { GatewayName } from "../../payments/gateway.port";
import { CardEncryption } from "../../payments/gateways/asaas/card-encryption";

export interface CheckoutConfig {
  gateway: GatewayName;
  /**
   * Chave pública para cifrar o cartão no navegador, quando o gateway dos
   * pedidos novos não tokeniza no navegador (Asaas). Nulo no gateway falso,
   * que tem tokenizador próprio.
   */
  cardEncryptionKey: CardEncryptionKey | null;
}

/**
 * O que o checkout no navegador precisa saber do gateway dos pedidos novos.
 * Vem da API para o navegador nunca preparar o cartão para um gateway e
 * pagar em outro.
 */
@Controller("checkout")
export class CheckoutConfigController {
  constructor(
    private readonly gateways: GatewayRegistry,
    private readonly cards: CardEncryption,
  ) {}

  @Get("config")
  config(): CheckoutConfig {
    const gateway = this.gateways.forNewOrders().name;
    return {
      gateway,
      cardEncryptionKey: gateway === "asaas" ? this.cards.publicKey() : null,
    };
  }
}
