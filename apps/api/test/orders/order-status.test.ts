import { describe, expect, it } from "vitest";
import {
  assertOrderTransition,
  assertSubOrderTransition,
  canTransitionOrder,
  InvalidTransitionError,
  ORDER_STATUSES,
} from "../../src/modules/orders/order-status";

describe("máquina de estados do pedido", () => {
  it.each([
    ["pending_payment", "authorized"],
    ["pending_payment", "paid"],
    ["pending_payment", "payment_failed"],
    ["authorized", "captured"],
    ["authorized", "canceled"],
    ["paid", "settled"],
    ["paid", "partially_refunded"],
    ["captured", "refunded"],
  ] as const)("permite %s → %s", (from, to) => {
    expect(() => assertOrderTransition(from, to)).not.toThrow();
  });

  it.each([
    ["authorized", "pending_payment"], // nunca volta
    ["captured", "authorized"],
    ["canceled", "captured"], // autorização liberada não captura
    ["payment_failed", "authorized"],
    ["pending_payment", "captured"], // não pula a autorização
    ["refunded", "partially_refunded"],
  ] as const)("recusa %s → %s", (from, to) => {
    expect(() => assertOrderTransition(from, to)).toThrow(
      InvalidTransitionError,
    );
  });

  it("estados finais não saem do lugar", () => {
    for (const final of ["canceled", "payment_failed", "refunded"] as const) {
      for (const to of ORDER_STATUSES)
        expect(canTransitionOrder(final, to)).toBe(false);
    }
  });
});

describe("máquina de estados do subpedido", () => {
  it("aceite e recusa só a partir de aguardando aceite", () => {
    expect(() =>
      assertSubOrderTransition("awaiting_acceptance", "accepted"),
    ).not.toThrow();
    expect(() =>
      assertSubOrderTransition("awaiting_acceptance", "expired"),
    ).not.toThrow();
    expect(() =>
      assertSubOrderTransition("awaiting_payment", "accepted"),
    ).toThrow(InvalidTransitionError);
    expect(() => assertSubOrderTransition("declined", "accepted")).toThrow(
      InvalidTransitionError,
    );
    expect(() => assertSubOrderTransition("accepted", "declined")).toThrow(
      InvalidTransitionError,
    );
  });
});
