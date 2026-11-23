import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from "@nestjs/common";
import type { Response } from "express";
import {
  GatewayInvalidOperationError,
  GatewayNotFoundError,
  GatewayTimeoutError,
  GatewayUnavailableError,
  IdempotencyConflictError,
  InvalidWebhookError,
} from "../payments/gateway.errors";
import { InvalidTransitionError } from "../modules/orders/order-status";
import { RefundLimitError } from "../modules/payments/refund-allocation";
import { BusinessRuleError } from "./business-rule.error";
import { ConflictError, NotFoundError } from "./domain-errors";

const STATUS_BY_ERROR: [new (...args: never[]) => Error, HttpStatus, string][] =
  [
    [NotFoundError, HttpStatus.NOT_FOUND, "Não encontrado"],
    [
      ConflictError,
      HttpStatus.CONFLICT,
      "Operação não permitida no estado atual",
    ],
    [
      RefundLimitError,
      HttpStatus.CONFLICT,
      "Estorno maior que o saldo disponível",
    ],
    [
      InvalidTransitionError,
      HttpStatus.CONFLICT,
      "Operação não permitida no estado atual",
    ],
    [
      IdempotencyConflictError,
      HttpStatus.UNPROCESSABLE_ENTITY,
      "Chave de idempotência reutilizada com outros dados",
    ],
    [InvalidWebhookError, HttpStatus.UNAUTHORIZED, "Webhook inválido"],
    [
      GatewayUnavailableError,
      HttpStatus.SERVICE_UNAVAILABLE,
      "Gateway indisponível, tente de novo",
    ],
    [
      GatewayTimeoutError,
      HttpStatus.GATEWAY_TIMEOUT,
      "Gateway sem resposta, tente de novo",
    ],
    [
      GatewayInvalidOperationError,
      HttpStatus.BAD_GATEWAY,
      "Operação recusada pelo gateway",
    ],
    [
      GatewayNotFoundError,
      HttpStatus.BAD_GATEWAY,
      "Recurso não encontrado no gateway",
    ],
  ];

/**
 * Traduz erros do domínio em respostas HTTP com mensagem genérica. O log
 * leva só o nome e a mensagem do erro, nunca o corpo da requisição.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(error: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();

    if (error instanceof HttpException) {
      response.status(error.getStatus()).json(error.getResponse());
      return;
    }

    // Regra do checkout: a mensagem foi escrita para o comprador.
    if (error instanceof BusinessRuleError) {
      this.logger.warn(`${error.name}: ${error.code}`);
      response.status(error.status).json({
        statusCode: error.status,
        code: error.code,
        message: error.message,
      });
      return;
    }

    const match = STATUS_BY_ERROR.find(([type]) => error instanceof type);
    const status = match?.[1] ?? HttpStatus.INTERNAL_SERVER_ERROR;
    const message = match?.[2] ?? "Erro interno";
    const err = error instanceof Error ? error : new Error(String(error));
    if (status >= 500) this.logger.error(`${err.name}: ${err.message}`);
    else this.logger.warn(`${err.name}: ${err.message}`);

    response.status(status).json({ statusCode: status, message });
  }
}
