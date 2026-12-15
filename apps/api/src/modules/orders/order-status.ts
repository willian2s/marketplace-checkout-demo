/**
 * Máquina de estados do pedido e do subpedido. As transições permitidas
 * ficam só aqui; todo update de status passa por `assertTransition` e é
 * condicional ao status atual no banco (`WHERE status = <de>`), então duas
 * requisições ao mesmo tempo nunca fazem a mesma transição duas vezes.
 */

export const ORDER_STATUSES = [
  "pending_payment", // cartão sendo autorizado ou Pix aguardando pagamento
  "authorized", // cartão com valor reservado, aguardando os vendedores
  // Cobrado na hora, aguardando os vendedores: Pix pago, ou cartão num
  // gateway sem captura adiada (Asaas).
  "paid",
  "captured", // cartão capturado (total ou parcial) depois dos aceites
  "settled", // cobrado na hora, com todas as respostas (recusas já estornadas)
  "canceled", // nenhum vendedor aceitou: autorização liberada
  "payment_failed", // recusado, gateway indisponível ou Pix vencido
  "partially_refunded",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const SUB_ORDER_STATUSES = [
  "awaiting_payment",
  "awaiting_acceptance",
  "accepted",
  "declined",
  "expired", // vendedor não respondeu no prazo: conta como recusa
  "canceled", // pagamento falhou
] as const;
export type SubOrderStatus = (typeof SUB_ORDER_STATUSES)[number];

const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_payment: ["authorized", "paid", "payment_failed"],
  authorized: ["captured", "canceled"],
  paid: ["settled", "partially_refunded", "refunded"],
  captured: ["partially_refunded", "refunded"],
  settled: ["partially_refunded", "refunded"],
  partially_refunded: ["partially_refunded", "refunded"],
  canceled: [],
  payment_failed: [],
  refunded: [],
};

const SUB_ORDER_TRANSITIONS: Record<SubOrderStatus, readonly SubOrderStatus[]> =
  {
    awaiting_payment: ["awaiting_acceptance", "canceled"],
    awaiting_acceptance: ["accepted", "declined", "expired"],
    accepted: [],
    declined: [],
    expired: [],
    canceled: [],
  };

export class InvalidTransitionError extends Error {
  override readonly name = "InvalidTransitionError";
}

export function canTransitionOrder(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  return ORDER_TRANSITIONS[from].includes(to);
}

export function canTransitionSubOrder(
  from: SubOrderStatus,
  to: SubOrderStatus,
): boolean {
  return SUB_ORDER_TRANSITIONS[from].includes(to);
}

export function assertOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
): void {
  if (!canTransitionOrder(from, to)) {
    throw new InvalidTransitionError(
      `Pedido não pode ir de ${from} para ${to}`,
    );
  }
}

export function assertSubOrderTransition(
  from: SubOrderStatus,
  to: SubOrderStatus,
): void {
  if (!canTransitionSubOrder(from, to)) {
    throw new InvalidTransitionError(
      `Subpedido não pode ir de ${from} para ${to}`,
    );
  }
}

/** Subpedido que já teve resposta (ou prazo vencido). */
export function isResolved(status: SubOrderStatus): boolean {
  return status === "accepted" || status === "declined" || status === "expired";
}
