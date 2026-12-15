import type { Cents } from "@checkout-demo/shared";

/**
 * Porta de gateway: tudo o que o domínio precisa de um provedor de
 * pagamentos. O domínio só conhece estes tipos; o formato de cada provedor
 * fica no adaptador (`gateways/*`).
 */

export const GATEWAY_NAMES = ["fake", "asaas"] as const;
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

/**
 * O que o provedor sabe fazer. O domínio escolhe o caminho por aqui, nunca
 * pelo nome do gateway.
 */
export interface GatewayCapabilities {
  /**
   * Reserva no cartão e captura depois, total ou parcial (`authorizeCard` e
   * `capture`). Sem isso, o cartão é cobrado na criação, já com o split
   * (`chargeCard`), como o Pix: o aceite não captura nada e a recusa vira
   * estorno da parte do vendedor.
   */
  deferredCapture: boolean;
  /**
   * O split da cobrança paga cada vendedor na carteira dele, sem
   * transferência separada. Sem isso, a cobrança fica com a plataforma e o
   * vendedor recebe pelo repasse (`transfer`).
   */
  nativeSplit: boolean;
}

/** Uma parte do split, por recebedor. A soma das partes é o valor cobrado. */
export interface SplitRule {
  recipientId: string;
  amount: Cents;
  /** Responde por chargeback. Exatamente uma regra deve ter `true`. */
  liable: boolean;
  /** Paga a taxa do gateway. Exatamente uma regra deve ter `true`. */
  chargeProcessingFee: boolean;
}

/**
 * Quanto de um estorno sai de cada recebedor com split nativo (a plataforma
 * responde pelo restante). Sem split nativo, o estorno sai todo da
 * plataforma, que ainda tem o valor, e a regra é ignorada.
 */
export interface RefundSplitRule {
  recipientId: string;
  amount: Cents;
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
  readonly capabilities: GatewayCapabilities;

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

  /**
   * Cobra o cartão na hora, já com o split (provedor sem `deferredCapture`).
   * Recusa do emissor não é erro: volta como cobrança `failed`, com o motivo.
   */
  chargeCard(input: {
    cardToken: string;
    amount: Cents;
    split: SplitRule[];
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

  /**
   * Estorno total ou parcial de uma cobrança paga. `split` diz quanto sai de
   * cada vendedor quando o split é nativo (ver `RefundSplitRule`).
   * `alreadyRefunded` é quanto da cobrança o domínio sabe estornado antes
   * deste estorno: o provedor sem chave de idempotência compara com o total
   * dele para saber se uma repetição já aconteceu. Os estornos de um pedido
   * são concluídos um de cada vez, em ordem, para esse número ser exato.
   */
  refund(input: {
    chargeId: string;
    amount: Cents;
    split?: RefundSplitRule[];
    alreadyRefunded?: Cents;
    idempotencyKey: string;
  }): Promise<GatewayCharge>;

  /**
   * Repasse ao recebedor da parte dele numa cobrança (provedor sem
   * `nativeSplit`); a confirmação chega por webhook. `sourceChargeId` é a
   * cobrança de origem, para o provedor que liga a transferência a ela.
   */
  transfer(input: {
    recipientId: string;
    amount: Cents;
    sourceChargeId: string;
    idempotencyKey: string;
  }): Promise<GatewayTransfer>;

  getCharge(chargeId: string): Promise<GatewayCharge>;

  /**
   * Verifica a autenticidade e normaliza o evento. Lança `InvalidWebhookError`.
   * Devolve `null` para um evento autêntico que o domínio não usa (o provedor
   * real manda mais tipos do que os da porta).
   */
  parseWebhook(webhook: IncomingWebhook): GatewayEvent | null;
}
