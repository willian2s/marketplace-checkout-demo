/**
 * Dinheiro sempre em centavos inteiros. Nada de `number` com casas decimais:
 * 0,1 + 0,2 não é 0,3 em ponto flutuante, e um centavo perdido no split vira
 * diferença na conciliação.
 */
declare const centsBrand: unique symbol;

export type Cents = number & { readonly [centsBrand]: true };

/** Converte um inteiro em `Cents`; recusa fração, negativo e valor inseguro. */
export function cents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Valor em centavos deve ser inteiro: ${value}`);
  }
  if (value < 0) {
    throw new RangeError(`Valor em centavos não pode ser negativo: ${value}`);
  }
  return value as Cents;
}

export const ZERO = cents(0);

export function add(...values: Cents[]): Cents {
  return cents(values.reduce((total, value) => total + value, 0));
}

/** Subtração que falha se o resultado for negativo. */
export function subtract(from: Cents, value: Cents): Cents {
  if (value > from) {
    throw new RangeError(`Subtração negativa: ${from} - ${value}`);
  }
  return cents(from - value);
}

export function multiply(value: Cents, quantity: number): Cents {
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError(`Quantidade inválida: ${quantity}`);
  }
  return cents(value * quantity);
}

/** Percentual em pontos-base: 1250 = 12,5%. */
export type BasisPoints = number;

function assertBasisPoints(bps: BasisPoints): void {
  if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    throw new RangeError(`Pontos-base fora de 0 a 10000: ${bps}`);
  }
}

/**
 * Divide um valor entre plataforma e vendedor pela comissão. A parte do
 * vendedor é arredondada para baixo e a sobra (no máximo 1 centavo) fica com
 * a plataforma, que é quem responde por taxas e chargeback.
 */
export function splitCommission(
  amount: Cents,
  commissionBps: BasisPoints,
): { platform: Cents; seller: Cents } {
  assertBasisPoints(commissionBps);
  const seller = cents(
    Math.floor((amount * (10_000 - commissionBps)) / 10_000),
  );
  return { platform: subtract(amount, seller), seller };
}

/** Desconto percentual arredondado para baixo (a favor de quem banca). */
export function percentage(amount: Cents, bps: BasisPoints): Cents {
  assertBasisPoints(bps);
  return cents(Math.floor((amount * bps) / 10_000));
}

/**
 * Reparte um valor na proporção dos pesos, sem perder nem criar centavos
 * (maior resto). Usado para distribuir estorno e desconto entre vendedores.
 */
export function allocate(amount: Cents, weights: readonly Cents[]): Cents[] {
  const totalWeight = weights.reduce((total, weight) => total + weight, 0);
  if (weights.length === 0 || totalWeight === 0) {
    throw new RangeError("Pesos devem ter soma maior que zero");
  }

  const shares = weights.map((weight, index) => {
    const exact = (amount * weight) / totalWeight;
    return { index, floor: Math.floor(exact), remainder: exact % 1 };
  });
  let leftover =
    amount - shares.reduce((total, share) => total + share.floor, 0);

  const result = shares.map((share) => share.floor);
  const byRemainder = [...shares].sort(
    (a, b) => b.remainder - a.remainder || a.index - b.index,
  );
  for (const share of byRemainder) {
    if (leftover === 0) break;
    result[share.index]! += 1;
    leftover -= 1;
  }
  return result.map(cents);
}

const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

export function formatBRL(value: Cents): string {
  return BRL.format(value / 100);
}
