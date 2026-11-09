import { describe, expect, it } from "vitest";
import {
  FAKE_TEST_CARDS,
  fakeCardToken,
  scenarioFromCardNumber,
  scenarioFromFakeToken,
} from "../src/test-cards";

describe("cartões de teste do gateway falso", () => {
  it("cada cenário tem um cartão", () => {
    const scenarios = FAKE_TEST_CARDS.map((card) => card.scenario);
    expect(new Set(scenarios).size).toBe(FAKE_TEST_CARDS.length);
  });

  it("reconhece o número com ou sem espaços", () => {
    expect(scenarioFromCardNumber("4000 0000 0000 0028")).toBe("declined");
    expect(scenarioFromCardNumber("4111111111111111")).toBeNull();
  });

  it("o token carrega o cenário e nada do número do cartão", () => {
    const token = fakeCardToken("approved", "abc123");
    expect(token).not.toContain("4000");
    expect(scenarioFromFakeToken(token)).toBe("approved");
    expect(scenarioFromFakeToken("tok_fake_unknown_x")).toBeNull();
    expect(scenarioFromFakeToken("card_123")).toBeNull();
  });
});
