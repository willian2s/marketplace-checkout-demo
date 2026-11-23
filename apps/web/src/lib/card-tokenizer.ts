import { fakeCardToken, scenarioFromCardNumber } from "@checkout-demo/shared";

/**
 * Tokenizador de cartão: roda no navegador e devolve só um token. Número,
 * validade e CVV nunca saem daqui para a nossa API. Com um provedor real
 * (027-07), a implementação chama o SDK dele com a mesma interface.
 */
export interface CardData {
  number: string;
  holder: string;
  expiry: string;
  cvv: string;
}

export interface CardTokenizer {
  tokenize(card: CardData): Promise<{ token: string; last4: string }>;
}

export class CardValidationError extends Error {
  constructor(
    readonly field: keyof CardData,
    message: string,
  ) {
    super(message);
    this.name = "CardValidationError";
  }
}

/** Validação local mínima, a mesma que um SDK de provedor faria. */
function validate(card: CardData): string {
  const digits = card.number.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) {
    throw new CardValidationError("number", "Número do cartão inválido");
  }
  if (card.holder.trim().length < 2) {
    throw new CardValidationError(
      "holder",
      "Informe o nome impresso no cartão",
    );
  }
  const expiry = /^(\d{2})\/(\d{2})$/.exec(card.expiry.trim());
  const month = expiry ? Number(expiry[1]) : 0;
  if (!expiry || month < 1 || month > 12) {
    throw new CardValidationError("expiry", "Validade no formato MM/AA");
  }
  const year = 2000 + Number(expiry[2]);
  const now = new Date();
  if (
    year < now.getFullYear() ||
    (year === now.getFullYear() && month < now.getMonth() + 1)
  ) {
    throw new CardValidationError("expiry", "Cartão vencido");
  }
  if (!/^\d{3,4}$/.test(card.cvv)) {
    throw new CardValidationError("cvv", "CVV com 3 ou 4 dígitos");
  }
  return digits;
}

/** Tokenizador do gateway falso: o número de teste escolhe o cenário. */
export const fakeCardTokenizer: CardTokenizer = {
  async tokenize(card) {
    const digits = validate(card);
    const scenario = scenarioFromCardNumber(digits);
    if (!scenario) {
      throw new CardValidationError(
        "number",
        "Use um dos cartões de teste listados (demonstração)",
      );
    }
    return {
      token: fakeCardToken(scenario, crypto.randomUUID().slice(0, 8)),
      last4: digits.slice(-4),
    };
  },
};
