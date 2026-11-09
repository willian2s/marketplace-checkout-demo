import { describe, expect, it } from "vitest";
import {
  add,
  allocate,
  cents,
  formatBRL,
  multiply,
  percentage,
  splitCommission,
  subtract,
} from "../src/money";

describe("cents", () => {
  it("aceita inteiros não negativos", () => {
    expect(cents(0)).toBe(0);
    expect(cents(12_990)).toBe(12_990);
  });

  it.each([0.5, -1, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    "recusa %s",
    (value) => {
      expect(() => cents(value)).toThrow(RangeError);
    },
  );
});

describe("operações", () => {
  it("soma, subtrai e multiplica sem ponto flutuante", () => {
    expect(add(cents(10), cents(20), cents(1))).toBe(31);
    expect(subtract(cents(100), cents(1))).toBe(99);
    expect(multiply(cents(1_999), 3)).toBe(5_997);
  });

  it("subtração negativa é erro", () => {
    expect(() => subtract(cents(1), cents(2))).toThrow(RangeError);
  });
});

describe("splitCommission", () => {
  it("divide pela comissão e soma o total", () => {
    expect(splitCommission(cents(10_000), 1_000)).toEqual({
      platform: 1_000,
      seller: 9_000,
    });
  });

  it("a sobra do arredondamento fica com a plataforma", () => {
    // 12,5% de R$ 0,99: vendedor recebe 86 (86,625 para baixo), plataforma 13.
    const result = splitCommission(cents(99), 1_250);
    expect(result).toEqual({ platform: 13, seller: 86 });
    expect(result.platform + result.seller).toBe(99);
  });

  it.each([0, 10_000])("aceita os extremos (%s pontos-base)", (bps) => {
    const result = splitCommission(cents(500), bps);
    expect(result.platform + result.seller).toBe(500);
  });

  it("recusa comissão fora da faixa", () => {
    expect(() => splitCommission(cents(100), 10_001)).toThrow(RangeError);
    expect(() => splitCommission(cents(100), 1.5)).toThrow(RangeError);
  });
});

describe("percentage", () => {
  it("arredonda para baixo", () => {
    expect(percentage(cents(999), 1_000)).toBe(99);
  });
});

describe("allocate", () => {
  it("reparte na proporção sem perder centavos", () => {
    const shares = allocate(cents(100), [cents(1), cents(1), cents(1)]);
    expect(shares).toEqual([34, 33, 33]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("dá o centavo extra a quem tem o maior resto", () => {
    expect(allocate(cents(10), [cents(7_000), cents(3_000)])).toEqual([7, 3]);
    expect(allocate(cents(5), [cents(2), cents(1)])).toEqual([3, 2]);
  });

  it("recusa pesos que somam zero", () => {
    expect(() => allocate(cents(10), [cents(0)])).toThrow(RangeError);
  });
});

describe("formatBRL", () => {
  it("formata em reais", () => {
    expect(formatBRL(cents(123_456)).replace(/\s/g, " ")).toBe("R$ 1.234,56");
  });
});
