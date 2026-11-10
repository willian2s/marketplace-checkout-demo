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
import { GATEWAY_NAMES } from "../../payments/gateway.port";
import type { GatewayName } from "../../payments/gateway.port";
import { WebhooksService } from "./webhooks.service";

/** Um endpoint por gateway. Responde 200 rápido, inclusive para evento repetido. */
@Controller("webhooks")
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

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
    const outcome = await this.webhooks.receive(gateway as GatewayName, {
      headers: request.headers,
      rawBody: request.rawBody.toString("utf8"),
    });
    return { received: true, outcome };
  }
}
