import type { Cents } from "@checkout-demo/shared";
import type {
  GatewayChargeStatus,
  GatewayTransferStatus,
  PaymentMethod,
  SplitRule,
} from "../../gateway.port";

/** Estado do gateway falso. Há uma versão no banco e outra em memória (testes). */

export interface FakeChargeRecord {
  id: string;
  method: PaymentMethod;
  status: GatewayChargeStatus;
  amount: Cents;
  capturedAmount: Cents;
  refundedAmount: Cents;
  failureReason: string | null;
  split: SplitRule[] | null;
  pixQrCode: string | null;
  pixExpiresAt: Date | null;
}

export interface FakeTransferRecord {
  id: string;
  recipientId: string;
  amount: Cents;
  status: GatewayTransferStatus;
}

/** Evento no formato do "provedor" falso, como vai no corpo do webhook. */
export interface FakeWireEvent {
  id: string;
  type: string;
  occurred_at: string;
  data: {
    charge_id?: string;
    transfer_id?: string;
    amount?: number;
    reason?: string;
  };
}

export interface FakeEventRecord {
  id: string;
  type: string;
  payload: FakeWireEvent;
  createdAt: Date;
  deliveredAt: Date | null;
}

export interface FakeGatewayTx {
  findIdempotencyKey(
    operation: string,
    key: string,
  ): Promise<{ requestHash: string; resourceId: string } | null>;
  saveIdempotencyKey(
    operation: string,
    key: string,
    requestHash: string,
    resourceId: string,
  ): Promise<void>;
  insertRecipient(recipient: { id: string; name: string }): Promise<void>;
  recipientExists(id: string): Promise<boolean>;
  insertCharge(charge: FakeChargeRecord): Promise<void>;
  findCharge(id: string): Promise<FakeChargeRecord | null>;
  updateCharge(charge: FakeChargeRecord): Promise<void>;
  insertTransfer(transfer: FakeTransferRecord): Promise<void>;
  findTransfer(id: string): Promise<FakeTransferRecord | null>;
  insertEvent(event: FakeEventRecord): Promise<void>;
}

export interface FakeGatewayStore {
  /** Cada operação do gateway roda inteira numa transação. */
  transaction<T>(work: (tx: FakeGatewayTx) => Promise<T>): Promise<T>;
  /** Eventos ainda não entregues, mais antigos primeiro. */
  pendingEvents(limit: number): Promise<FakeEventRecord[]>;
  markDelivered(eventId: string, deliveredAt: Date): Promise<void>;
}
