/** Erros que o domínio trata de forma diferente, independentemente do provedor. */

/** Falha temporária: pode tentar de novo com a mesma chave de idempotência. */
export class GatewayUnavailableError extends Error {
  override readonly name = "GatewayUnavailableError";
}

/**
 * Sem resposta a tempo: o resultado é desconhecido (a operação pode ter
 * acontecido). Repetir com a mesma chave de idempotência devolve o resultado
 * real, sem duplicar.
 */
export class GatewayTimeoutError extends Error {
  override readonly name = "GatewayTimeoutError";
}

/** A operação não é válida no estado atual da cobrança (ex.: capturar duas vezes). */
export class GatewayInvalidOperationError extends Error {
  override readonly name = "GatewayInvalidOperationError";
}

/** Mesma chave de idempotência com parâmetros diferentes: erro de quem chamou. */
export class IdempotencyConflictError extends Error {
  override readonly name = "IdempotencyConflictError";
}

export class InvalidWebhookError extends Error {
  override readonly name = "InvalidWebhookError";
}

export class GatewayNotFoundError extends Error {
  override readonly name = "GatewayNotFoundError";
}
