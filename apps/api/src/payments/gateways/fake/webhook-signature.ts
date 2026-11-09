import { createHmac, timingSafeEqual } from "node:crypto";

/** Cabeçalho de assinatura dos webhooks do gateway falso. */
export const FAKE_SIGNATURE_HEADER = "x-fake-signature";

/** Janela aceita entre a assinatura e o recebimento (contra reenvio de capturas antigas). */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

function hmac(secret: string, timestamp: number, rawBody: string): string {
  return createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
}

/** Valor do cabeçalho: `t=<segundos>,v1=<hmac-sha256 hex de "t.corpo">`. */
export function signWebhook(
  secret: string,
  rawBody: string,
  timestamp: number,
): string {
  return `t=${timestamp},v1=${hmac(secret, timestamp, rawBody)}`;
}

export function isValidSignature(
  secret: string,
  rawBody: string,
  header: string | undefined,
  nowSeconds: number,
): boolean {
  if (!header) return false;
  const parts = new Map(
    header.split(",").map((part) => {
      const [key = "", ...rest] = part.trim().split("=");
      return [key, rest.join("=")] as const;
    }),
  );
  const timestamp = Number(parts.get("t"));
  const received = parts.get("v1") ?? "";
  if (!Number.isInteger(timestamp) || !/^[0-9a-f]{64}$/.test(received))
    return false;
  if (Math.abs(nowSeconds - timestamp) > SIGNATURE_TOLERANCE_SECONDS)
    return false;

  const expected = Buffer.from(hmac(secret, timestamp, rawBody), "hex");
  return timingSafeEqual(expected, Buffer.from(received, "hex"));
}
