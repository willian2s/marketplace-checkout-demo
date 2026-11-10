import { createHash } from "node:crypto";
import type { Prisma } from "../generated/prisma/client";
import { IdempotencyConflictError } from "../payments/gateway.errors";

/** Formato aceito no cabeçalho `Idempotency-Key`. */
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{8,100}$/;

export function requestHash(request: unknown): string {
  return createHash("sha256").update(JSON.stringify(request)).digest("hex");
}

/**
 * Reserva a chave para um recurso, dentro da transação de quem cria o
 * recurso. Se a chave já existe, devolve o recurso dela (mesmos dados) ou
 * falha (dados diferentes). `ON CONFLICT DO NOTHING` não aborta a transação,
 * e uma segunda requisição com a mesma chave espera a primeira terminar.
 */
export async function claimIdempotencyKey(
  tx: Prisma.TransactionClient,
  input: { scope: string; key: string; request: unknown; resourceId: string },
): Promise<{ claimed: true } | { claimed: false; resourceId: string }> {
  const hash = requestHash(input.request);
  const { count } = await tx.idempotencyKey.createMany({
    data: [
      {
        scope: input.scope,
        key: input.key,
        requestHash: hash,
        resourceId: input.resourceId,
      },
    ],
    skipDuplicates: true,
  });
  if (count === 1) return { claimed: true };

  const existing = await tx.idempotencyKey.findUniqueOrThrow({
    where: { scope_key: { scope: input.scope, key: input.key } },
  });
  if (existing.requestHash !== hash) {
    throw new IdempotencyConflictError(
      `Chave reutilizada com outros dados: ${input.scope}`,
    );
  }
  return { claimed: false, resourceId: existing.resourceId };
}

/** Busca sem reservar: a repetição de uma requisição já concluída nem abre transação. */
export async function findIdempotencyKey(
  db: Pick<Prisma.TransactionClient, "idempotencyKey">,
  input: { scope: string; key: string; request: unknown },
): Promise<string | null> {
  const existing = await db.idempotencyKey.findUnique({
    where: { scope_key: { scope: input.scope, key: input.key } },
  });
  if (!existing) return null;
  if (existing.requestHash !== requestHash(input.request)) {
    throw new IdempotencyConflictError(
      `Chave reutilizada com outros dados: ${input.scope}`,
    );
  }
  return existing.resourceId;
}
