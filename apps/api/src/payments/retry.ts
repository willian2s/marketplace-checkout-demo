import { GatewayTimeoutError, GatewayUnavailableError } from "./gateway.errors";

/**
 * Repete uma chamada ao gateway em falha temporária ou tempo esgotado. Só é
 * seguro porque toda chamada leva uma chave de idempotência fixa: se a
 * primeira tentativa aconteceu de fato, a repetição devolve o mesmo
 * resultado em vez de cobrar de novo.
 */
export async function withGatewayRetry<T>(
  call: () => Promise<T>,
  { attempts = 3, delayMs = 200 }: { attempts?: number; delayMs?: number } = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await call();
    } catch (error) {
      const retryable =
        error instanceof GatewayUnavailableError ||
        error instanceof GatewayTimeoutError;
      if (!retryable || attempt >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, delayMs * attempt));
    }
  }
}
