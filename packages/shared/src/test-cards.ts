/**
 * Cartões de teste do gateway falso. O número escolhe o cenário; o checkout
 * mostra esta lista na tela. Nenhum é um cartão real.
 */
export const FAKE_CARD_SCENARIOS = [
  "approved",
  "declined",
  "unavailable",
  "timeout",
] as const;

export type FakeCardScenario = (typeof FAKE_CARD_SCENARIOS)[number];

export const FAKE_TEST_CARDS: readonly {
  number: string;
  scenario: FakeCardScenario;
  label: string;
}[] = [
  { number: "4000000000000010", scenario: "approved", label: "Aprovado" },
  {
    number: "4000000000000028",
    scenario: "declined",
    label: "Recusado pelo emissor",
  },
  {
    number: "4000000000000036",
    scenario: "unavailable",
    label: "Gateway indisponível (erro temporário)",
  },
  { number: "4000000000000044", scenario: "timeout", label: "Tempo esgotado" },
];

const TOKEN_PREFIX = "tok_fake_";

/** Token que o tokenizador falso devolve para um cenário. */
export function fakeCardToken(
  scenario: FakeCardScenario,
  nonce: string,
): string {
  return `${TOKEN_PREFIX}${scenario}_${nonce}`;
}

/** Cenário de um token do tokenizador falso, ou `null` se o token for inválido. */
export function scenarioFromFakeToken(token: string): FakeCardScenario | null {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const scenario = token.slice(TOKEN_PREFIX.length).split("_")[0];
  return (FAKE_CARD_SCENARIOS as readonly string[]).includes(scenario ?? "")
    ? (scenario as FakeCardScenario)
    : null;
}

/** Cenário de um número de cartão de teste (o tokenizador falso usa isto). */
export function scenarioFromCardNumber(
  cardNumber: string,
): FakeCardScenario | null {
  const digits = cardNumber.replace(/\D/g, "");
  return (
    FAKE_TEST_CARDS.find((card) => card.number === digits)?.scenario ?? null
  );
}
