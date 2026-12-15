const BRL = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});

const DATE_TIME = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
  timeStyle: "short",
});

const DATE = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  dateStyle: "short",
});

/** Centavos inteiros para "R$ 1.234,56". */
export function formatMoney(cents: number): string {
  return BRL.format(cents / 100);
}

export function formatDateTime(value: string | Date): string {
  return DATE_TIME.format(new Date(value));
}

export function formatDate(value: string | Date): string {
  return DATE.format(new Date(value));
}

/** Pontos-base para "12%" ou "12,5%". */
export function formatPercent(bps: number): string {
  return `${(bps / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

export const SHIPPING_LABELS: Record<string, string> = {
  economy: "Econômica",
  express: "Expressa",
};

export const PAYMENT_LABELS: Record<string, string> = {
  credit_card: "Cartão de crédito",
  pix: "Pix",
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_payment: "Aguardando pagamento",
  authorized: "Valor reservado no cartão",
  paid: "Pago",
  captured: "Cobrado",
  settled: "Concluído",
  canceled: "Cancelado",
  payment_failed: "Pagamento recusado",
  partially_refunded: "Estornado em parte",
  refunded: "Estornado",
};

/** Tom do selo de estado do pedido. */
export function orderStatusTone(
  status: string,
): "info" | "success" | "warning" | "danger" {
  if (["payment_failed", "canceled"].includes(status)) return "danger";
  if (["captured", "paid", "settled"].includes(status)) return "success";
  if (["partially_refunded", "refunded"].includes(status)) return "warning";
  return "info";
}

export const SUB_ORDER_STATUS_LABELS: Record<string, string> = {
  awaiting_payment: "Aguardando pagamento",
  awaiting_acceptance: "Aguardando o vendedor",
  accepted: "Aceito pelo vendedor",
  declined: "Recusado pelo vendedor",
  expired: "Sem resposta no prazo",
  canceled: "Cancelado",
};

export const PAYOUT_STATUS_LABELS: Record<string, string> = {
  transfer_requested: "Repasse pedido",
  transferred: "Repasse concluído",
  failed: "Repasse recusado",
};

const EVENT_LABELS: Record<string, string> = {
  "order.created": "Pedido criado",
  "payment.authorized": "Valor reservado no cartão",
  "payment.failed": "Pagamento recusado",
  "payment.captured": "Cobrança capturada",
  "payment.canceled": "Reserva liberada",
  "payment.paid": "Pagamento confirmado",
  "payment.refunded": "Estorno concluído",
  "pix.created": "Pix gerado",
  "coupon.released": "Uso do cupom devolvido",
  "order.settled": "Pedido liquidado",
  "sub_order.accepted": "Vendedor aceitou",
  "sub_order.declined": "Vendedor recusou",
  "sub_order.expired": "Prazo de aceite vencido",
  "sub_order.shipped": "Pacote enviado",
  "sub_order.delivered": "Pacote entregue",
  "refund.requested": "Estorno pedido",
  "refund.failed": "Estorno recusado",
  "payout.requested": "Repasse pedido",
  "payout.transferred": "Repasse concluído",
  "payout.failed": "Repasse recusado",
  "webhook.processed": "Webhook recebido",
  "webhook.duplicate": "Webhook repetido ignorado",
};

export function eventLabel(type: string): string {
  return EVENT_LABELS[type] ?? type;
}

export function label(map: Record<string, string>, value: string): string {
  return map[value] ?? value;
}
