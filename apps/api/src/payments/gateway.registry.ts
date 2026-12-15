import { Inject, Injectable } from "@nestjs/common";
import { ENV } from "../config/config.module";
import type { Env } from "../config/env";
import { GatewayNotFoundError } from "./gateway.errors";
import type { GatewayName, PaymentGateway } from "./gateway.port";
import { AsaasGateway } from "./gateways/asaas/asaas-gateway";
import { FakeGateway } from "./gateways/fake/fake-gateway";

export const PAYMENT_GATEWAYS = Symbol("PAYMENT_GATEWAYS");

/**
 * Escolhe o gateway. Pedidos novos usam o da configuração; captura,
 * cancelamento, estorno e repasse usam sempre o gateway de origem do pedido
 * (`forOrigin`), mesmo que a configuração tenha mudado depois.
 */
@Injectable()
export class GatewayRegistry {
  constructor(
    @Inject(PAYMENT_GATEWAYS) private readonly gateways: PaymentGateway[],
    @Inject(ENV) private readonly env: Env,
  ) {}

  forNewOrders(): PaymentGateway {
    return this.forOrigin(this.env.PAYMENT_GATEWAY);
  }

  forOrigin(name: GatewayName): PaymentGateway {
    const gateway = this.gateways.find((candidate) => candidate.name === name);
    if (!gateway)
      throw new GatewayNotFoundError(`Gateway não configurado: ${name}`);
    return gateway;
  }

  /** Se o gateway está configurado nesta instalação. */
  has(name: GatewayName): boolean {
    return this.gateways.some((candidate) => candidate.name === name);
  }

  /** Gateway falso, para os recursos que só existem nele (simular Pix). */
  fake(): FakeGateway {
    const gateway = this.forOrigin("fake");
    if (!(gateway instanceof FakeGateway))
      throw new GatewayNotFoundError("Gateway falso ausente");
    return gateway;
  }

  /** Asaas, para o que só ele tem: confirmar Pix no sandbox, validar saque. */
  asaas(): AsaasGateway {
    const gateway = this.forOrigin("asaas");
    if (!(gateway instanceof AsaasGateway))
      throw new GatewayNotFoundError("Asaas ausente");
    return gateway;
  }
}
