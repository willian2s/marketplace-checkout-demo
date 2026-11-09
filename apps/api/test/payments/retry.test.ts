import { describe, expect, it, vi } from "vitest";
import {
  GatewayInvalidOperationError,
  GatewayTimeoutError,
} from "../../src/payments/gateway.errors";
import { withGatewayRetry } from "../../src/payments/retry";

describe("withGatewayRetry", () => {
  it("repete tempo esgotado e devolve o resultado", async () => {
    const call = vi
      .fn()
      .mockRejectedValueOnce(new GatewayTimeoutError("t"))
      .mockResolvedValueOnce("ok");
    await expect(withGatewayRetry(call, { delayMs: 0 })).resolves.toBe("ok");
    expect(call).toHaveBeenCalledTimes(2);
  });

  it("não repete erro de regra de negócio", async () => {
    const call = vi
      .fn()
      .mockRejectedValue(new GatewayInvalidOperationError("x"));
    await expect(withGatewayRetry(call, { delayMs: 0 })).rejects.toBeInstanceOf(
      GatewayInvalidOperationError,
    );
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("desiste depois das tentativas", async () => {
    const call = vi.fn().mockRejectedValue(new GatewayTimeoutError("t"));
    await expect(
      withGatewayRetry(call, { attempts: 3, delayMs: 0 }),
    ).rejects.toBeInstanceOf(GatewayTimeoutError);
    expect(call).toHaveBeenCalledTimes(3);
  });
});
