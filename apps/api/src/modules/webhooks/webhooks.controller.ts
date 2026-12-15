import {
  BadRequestException,
  Controller,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request } from "express";
import { GatewayNotFoundError } from "../../payments/gateway.errors";
import { GATEWAY_NAMES } from "../../payments/gateway.port";
import type { GatewayName } from "../../payments/gateway.port";
import { WebhooksService } from "./webhooks.service";
import { WithdrawalValidationService } from "./withdrawal-validation.service";

/** Um endpoint por gateway. Responde 200 rápido, inclusive para evento repetido. */
@Controller("webhooks")
export class WebhooksController {
  constructor(
    private readonly webhooks: WebhooksService,
    private readonly withdrawals: WithdrawalValidationService,
  ) {}

  /**
   * Validação de saque do Asaas: aprova ou recusa o estorno Pix antes de ele
   * sair (no lugar do token SMS). Sempre 200 com a decisão no corpo; token
   * errado é 401, que o Asaas conta como falha.
   */
  @Post("asaas/withdrawal-validation")
  @HttpCode(200)
  async validateWithdrawal(@Req() request: RawBodyRequest<Request>) {
    if (!request.rawBody) {
      throw new BadRequestException("Corpo ausente");
    }
    try {
      return await this.withdrawals.decide({
        headers: request.headers,
        rawBody: request.rawBody.toString("utf8"),
      });
    } catch (error) {
      if (error instanceof GatewayNotFoundError) throw new NotFoundException();
      throw error;
    }
  }

  @Post(":gateway")
  @HttpCode(200)
  async receive(
    @Param("gateway") gateway: string,
    @Req() request: RawBodyRequest<Request>,
  ) {
    if (!GATEWAY_NAMES.includes(gateway as GatewayName)) {
      throw new NotFoundException();
    }
    // A assinatura é calculada sobre o corpo exatamente como chegou.
    if (!request.rawBody) {
      throw new BadRequestException("Corpo ausente");
    }
    try {
      const outcome = await this.webhooks.receive(gateway as GatewayName, {
        headers: request.headers,
        rawBody: request.rawBody.toString("utf8"),
      });
      return { received: true, outcome };
    } catch (error) {
      // Gateway conhecido, mas sem chaves nesta instalação: para quem envia,
      // o endpoint não existe.
      if (error instanceof GatewayNotFoundError) throw new NotFoundException();
      throw error;
    }
  }
}
