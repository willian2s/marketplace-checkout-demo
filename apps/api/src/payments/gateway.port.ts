import type { Cents } from "@checkout-demo/shared";

/**
 * Porta de gateway: tudo o que o domínio precisa de um provedor de
 * pagamentos. O domínio só conhece estes tipos; o formato de cada provedor
 * fica no adaptador (`gateways/*`).
 */

export const GATEWAY_NAMES = ["fake", "pagarme"] as const;
export type GatewayName = (typeof GATEWAY_NAMES)[number];

export type PaymentMethod = "credit_card" | "pix";

export type GatewayChargeStatus =
  | "pending" // Pix aguardando pagamento
  | "authorized" // cartão com valor reservado, ainda não capturado
  | "paid" // capturado (cartão) ou pago (Pix)
  | "canceled" // autorização liberada sem captura
  | "failed" // recusado ou expirado
  | "partially_refunded"
  | "refunded";

/** Uma parte do split, por recebedor. A soma das partes é o valor cobrado. */
export interface SplitRule {
  recipientId: string;
  amount: Cents;
  /** Responde por chargeback. Exatamente uma regra deve ter `true`. */
  liable: boolean;
  /** Paga a taxa do gateway. Exatamente uma regra deve ter `true`. */
  chargeProcessingFee: boolean;
}

export interface GatewayCharge {
  id: string;
  method: PaymentMethod;
  status: GatewayChargeStatus;
  amount: Cents;
  capturedAmount: Cents;
  refundedAmount: Cents;
  failureReason: string | null;
  pix: { qrCode: string; expiresAt: Date } | null;
}

export type GatewayTransferStatus = "pending" | "paid" | "failed";

export interface GatewayTransfer {
  id: string;
  recipientId: string;
  amount: Cents;
  status: GatewayTransferStatus;
}

export type GatewayEvent =
  | {
      id: string;
      type: "charge.paid";
      occurredAt: Date;
      chargeId: string;
      amount: Cents;
    }
  | {
      id: string;
      type: "charge.payment_failed";
      occurredAt: Date;
      chargeId: string;
      /** Motivo normalizado (ex.: `declined_by_issuer`, `pix_expired`), se o provedor informar. */
      reason: string | null;
    }
  | { id: string; type: "charge.canceled"; occurredAt: Date; chargeId: string }
  | {
      id: string;
      type: "charge.refunded";
      occurredAt: Date;
      chargeId: string;
      amount: Cents;
    }
  | { id: string; type: "transfer.paid"; occurredAt: Date; transferId: string }
  | {
      id: string;
      type: "transfer.failed";
      occurredAt: Date;
      transferId: string;
    };

export type GatewayEventType = GatewayEvent["type"];

/** Requisição de webhook como chegou: o corpo cru é necessário para a assinatura. */
export interface IncomingWebhook {
  headers: Record<string, string | string[] | undefined>;
  rawBody: string;
}

export interface PaymentGateway {
  readonly name: GatewayName;

  createRecipient(input: {
    name: string;
    idempotencyKey: string;
  }): Promise<{ recipientId: string }>;

  /** Reserva o valor no cartão (sem capturar). O cartão chega só como token. */
  authorizeCard(input: {
    cardToken: string;
    amount: Cents;
    idempotencyKey: string;
  }): Promise<GatewayCharge>;

  /** Cobrança Pix. No Pix não há reserva: o split vai na criação. */
  createPixCharge(input: {
    amount: Cents;
    split: SplitRule[];
    expiresInSeconds: number;
    idempotencyKey: string;
  }): Promise<GatewayCharge>;

  /** Captura total ou parcial de uma autorização, com o split da parte capturada. */
  capture(input: {
    chargeId: string;
    amount: Cents;
    split: SplitRule[];
    idempotencyKey: string;
  }): Promise<GatewayCharge>;

  /** Libera uma autorização não capturada. */
  cancel(input: {
    chargeId: string;
    idempotencyKey: string;
  }): Promise<GatewayCharge>;

  /** Estorno total ou parcial de uma cobrança paga. */
  refund(input: {
    chargeId: string;
    amount: Cents;
    idempotencyKey: string;
  }): Promise<GatewayCharge>;

  /** Transferência do saldo de um recebedor; a confirmação chega por webhook. */
  transfer(input: {
    recipientId: string;
    amount: Cents;
    idempotencyKey: string;
  }): Promise<GatewayTransfer>;

  getCharge(chargeId: string): Promise<GatewayCharge>;

  /** Verifica a autenticidade e normaliza o evento. Lança `InvalidWebhookError`. */
  parseWebhook(webhook: IncomingWebhook): GatewayEvent;
}
