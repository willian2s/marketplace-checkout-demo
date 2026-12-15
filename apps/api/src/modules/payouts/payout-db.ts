import type { Prisma } from "../../generated/prisma/client";
import type { GatewayName } from "../../payments/gateway.port";
import { recordEvent } from "../orders/order-db";

/** Repasse pedido ou concluído: a parte do vendedor já não está com a plataforma. */
export const ACTIVE_PAYOUT_STATUSES = ["transfer_requested", "transferred"];

/** Direito de arrependimento: 7 dias a partir da entrega (CDC, art. 49). */
export const WITHDRAWAL_DAYS = 7;

const DAY_MS = 86_400_000;

/**
 * A partir de quando o repasse de um subpedido pode sair: o que vier por
 * último entre o fim do arrependimento (entrega + 7 dias) e o prazo de
 * liberação do vendedor (cobrança + N dias do cadastro). Nulo enquanto não
 * houver cobrança ou entrega. Dias corridos.
 */
export function payoutAvailableAt(input: {
  chargedAt: Date | null;
  deliveredAt: Date | null;
  payoutDelayDays: number;
}): Date | null {
  if (!input.chargedAt || !input.deliveredAt) return null;
  return new Date(
    Math.max(
      input.deliveredAt.getTime() + WITHDRAWAL_DAYS * DAY_MS,
      input.chargedAt.getTime() + input.payoutDelayDays * DAY_MS,
    ),
  );
}

/**
 * Aplica o resultado de uma transferência, dentro da transação que registrou
 * o webhook. A troca de status é condicional (`transfer_requested` → final),
 * então um evento repetido ou atrasado não muda um repasse já concluído.
 */
export async function applyTransferEvent(
  tx: Prisma.TransactionClient,
  gateway: GatewayName,
  transferId: string,
  outcome: "paid" | "failed",
): Promise<void> {
  const payout = await tx.payout.findUnique({
    where: { gateway_transferId: { gateway, transferId } },
  });
  if (!payout) {
    // O webhook chegou antes de a API gravar o id da transferência (a
    // resposta do gateway e o webhook correm em paralelo, e há provedores em
    // que o evento sai junto com a resposta). Pedir nova entrega
    // atrasaria o repasse, e há provedores que tentam só três vezes. O
    // resultado fica guardado e é aplicado quando o id for gravado
    // (`applyEarlyTransferOutcome`).
    await tx.earlyTransferOutcome.createMany({
      data: [{ gateway, transferId, outcome }],
      skipDuplicates: true,
    });
    return;
  }

  const { count } = await tx.payout.updateMany({
    where: { id: payout.id, status: "transfer_requested", transferId },
    data:
      outcome === "paid"
        ? { status: "transferred", transferredAt: new Date() }
        : { status: "failed", failureReason: "transfer_failed" },
  });
  if (count === 0) return;

  await recordEvent(
    tx,
    payout.orderId,
    outcome === "paid" ? "payout.transferred" : "payout.failed",
    {
      payoutId: payout.id,
      subOrderId: payout.subOrderId,
      amount: payout.amountCents,
    },
  );
}

/**
 * Logo depois de gravar o id da transferência no repasse, na mesma
 * transação: aplica o resultado que tenha chegado antes por webhook.
 */
export async function applyEarlyTransferOutcome(
  tx: Prisma.TransactionClient,
  gateway: GatewayName,
  transferId: string,
): Promise<void> {
  const early = await tx.earlyTransferOutcome.findUnique({
    where: { gateway_transferId: { gateway, transferId } },
  });
  if (!early) return;
  await applyTransferEvent(
    tx,
    gateway,
    transferId,
    early.outcome as "paid" | "failed",
  );
  await tx.earlyTransferOutcome.delete({
    where: { gateway_transferId: { gateway, transferId } },
  });
}
