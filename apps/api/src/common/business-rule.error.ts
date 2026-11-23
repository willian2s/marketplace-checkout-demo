/**
 * Regra de negócio do checkout que o comprador precisa entender (cupom
 * esgotado, cotação vencida). Diferente dos outros erros de domínio, a
 * mensagem é escrita para ser mostrada na tela e o `code` permite à interface
 * reagir (por exemplo, refazer a cotação).
 */
export class BusinessRuleError extends Error {
  override readonly name = "BusinessRuleError";

  constructor(
    readonly status: 409 | 422,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
