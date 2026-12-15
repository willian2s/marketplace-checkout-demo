import { createHash, randomUUID } from "node:crypto";
import {
  add,
  cents,
  scenarioFromFakeToken,
  subtract,
} from "@checkout-demo/shared";
import type { Cents } from "@checkout-demo/shared";
import {
  GatewayInvalidOperationError,
  GatewayNotFoundError,
  GatewayTimeoutError,
  GatewayUnavailableError,
  IdempotencyConflictError,
  InvalidWebhookError,
} from "../../gateway.errors";
import type {
  GatewayCapabilities,
  GatewayCharge,
  GatewayEvent,
  GatewayTransfer,
  IncomingWebhook,
  PaymentGateway,
  RefundSplitRule,
  SplitRule,
} from "../../gateway.port";
import { assertValidSplit } from "../../split";
import type {
  FakeChargeRecord,
  FakeGatewayStore,
  FakeGatewayTx,
  FakeWireEvent,
} from "./fake-gateway.store";
import { FAKE_SIGNATURE_HEADER, isValidSignature } from "./webhook-signature";

/**
 * Recebedor cujo id termina assim tem a transferência recusada
 * (`transfer.failed`), para demonstrar e testar a falha do repasse.
 */
export const FAKE_BLOCKED_RECIPIENT_SUFFIX = "_blocked";

/**
 * Como o gateway falso cobra: `deferred` reserva e captura depois (o padrão,
 * como a maioria dos adquirentes); `immediate` cobra o cartão na hora, com
 * split nativo, como o Asaas. O segundo modo existe para testar e demonstrar
 * o caminho do provedor sem captura adiada sem credenciais.
 */
export type FakeCaptureMode = "deferred" | "immediate";

export interface FakeGatewayOptions {
  webhookSecret: string;
  /** Lido a cada uso: os testes trocam o modo sem recriar o gateway. */
  captureMode?: () => FakeCaptureMode;
  now?: () => Date;
  newId?: (prefix: string) => string;
}

/**
 * Gateway falso, determinístico, para testes e para a demonstração sem
 * credenciais. Imita o que importa de um provedor real: cartão só por token,
 * autorização e captura separadas, split validado, idempotência por chave,
 * tempo esgotado com resultado desconhecido e eventos assinados por webhook.
 */
export class FakeGateway implements PaymentGateway {
  readonly name = "fake" as const;
  private readonly now: () => Date;
  private readonly captureMode: () => FakeCaptureMode;
  private readonly newId: (prefix: string) => string;

  constructor(
    private readonly store: FakeGatewayStore,
    private readonly options: FakeGatewayOptions,
  ) {
    this.now = options.now ?? (() => new Date());
    this.captureMode = options.captureMode ?? (() => "deferred");
    this.newId =
      options.newId ??
      ((prefix) => `${prefix}_${randomUUID().replaceAll("-", "")}`);
  }

  get capabilities(): GatewayCapabilities {
    const immediate = this.captureMode() === "immediate";
    return { deferredCapture: !immediate, nativeSplit: immediate };
  }

  async createRecipient(input: { name: string; idempotencyKey: string }) {
    const recipientId = await this.store.transaction((tx) =>
      this.idempotent(
        tx,
        "recipient",
        input.idempotencyKey,
        { name: input.name },
        async () => {
          const id = this.newId("rp_fake");
          await tx.insertRecipient({ id, name: input.name });
          return id;
        },
      ),
    );
    return { recipientId: recipientId.resourceId };
  }

  async authorizeCard(input: {
    cardToken: string;
    amount: Cents;
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    const scenario = scenarioFromFakeToken(input.cardToken);
    if (scenario === null) {
      throw new GatewayInvalidOperationError("Token de cartão inválido");
    }
    if (scenario === "unavailable") {
      throw new GatewayUnavailableError(
        "Gateway falso indisponível (cenário de teste)",
      );
    }
    this.assertPositive(input.amount);

    const { charge, created } = await this.store.transaction(async (tx) => {
      const result = await this.idempotent(
        tx,
        "authorize",
        input.idempotencyKey,
        { cardToken: input.cardToken, amount: input.amount },
        async () => {
          const declined = scenario === "declined";
          const record: FakeChargeRecord = {
            ...this.emptyCharge(
              this.newId("ch_fake"),
              "credit_card",
              input.amount,
            ),
            status: declined ? "failed" : "authorized",
            failureReason: declined ? "declined_by_issuer" : null,
          };
          await tx.insertCharge(record);
          if (declined) {
            await this.emit(tx, "charge.payment_failed", {
              charge_id: record.id,
              reason: "declined_by_issuer",
            });
          }
          return record.id;
        },
      );
      return {
        charge: await this.mustFindCharge(tx, result.resourceId),
        created: result.created,
      };
    });

    // A autorização aconteceu, mas a resposta "se perdeu". Repetir com a mesma
    // chave devolve esta cobrança em vez de reservar o valor duas vezes.
    if (scenario === "timeout" && created) {
      throw new GatewayTimeoutError("Tempo esgotado (cenário de teste)");
    }
    return this.toCharge(charge);
  }

  /**
   * Cobrança imediata: reserva e captura o total com o split, cada passo com
   * a própria chave derivada. Repetir com a mesma chave devolve a mesma
   * cobrança, inclusive depois de um tempo esgotado na reserva.
   */
  async chargeCard(input: {
    cardToken: string;
    amount: Cents;
    split: SplitRule[];
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    assertValidSplit(input.amount, input.split);
    const authorized = await this.authorizeCard({
      cardToken: input.cardToken,
      amount: input.amount,
      idempotencyKey: `${input.idempotencyKey}:authorize`,
    });
    if (authorized.status !== "authorized") return authorized;
    return this.capture({
      chargeId: authorized.id,
      amount: input.amount,
      split: input.split,
      idempotencyKey: `${input.idempotencyKey}:capture`,
    });
  }

  async createPixCharge(input: {
    amount: Cents;
    split: SplitRule[];
    expiresInSeconds: number;
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    this.assertPositive(input.amount);
    assertValidSplit(input.amount, input.split);

    const charge = await this.store.transaction(async (tx) => {
      await this.assertRecipientsExist(tx, input.split);
      const { resourceId } = await this.idempotent(
        tx,
        "pix",
        input.idempotencyKey,
        {
          amount: input.amount,
          split: input.split,
          expiresInSeconds: input.expiresInSeconds,
        },
        async () => {
          const id = this.newId("ch_fake");
          await tx.insertCharge({
            ...this.emptyCharge(id, "pix", input.amount),
            status: "pending",
            split: input.split,
            pixQrCode: `00020126FAKEPIX${id}5204000053039865802BR6009SAO PAULO`,
            pixExpiresAt: new Date(
              this.now().getTime() + input.expiresInSeconds * 1000,
            ),
          });
          return id;
        },
      );
      return this.mustFindCharge(tx, resourceId);
    });
    return this.toCharge(charge);
  }

  /** Só no gateway falso: o "banco do comprador" paga o Pix (botão da demonstração). */
  async simulatePixPayment(chargeId: string): Promise<GatewayCharge> {
    const charge = await this.store.transaction(async (tx) => {
      const record = await this.mustFindCharge(tx, chargeId);
      if (record.method !== "pix" || record.status !== "pending") {
        throw new GatewayInvalidOperationError(
          `Pix não está pendente: ${record.status}`,
        );
      }
      if (record.pixExpiresAt && record.pixExpiresAt < this.now()) {
        record.status = "failed";
        record.failureReason = "pix_expired";
        await tx.updateCharge(record);
        await this.emit(tx, "charge.payment_failed", {
          charge_id: record.id,
          reason: "pix_expired",
        });
        return record;
      }
      record.status = "paid";
      record.capturedAmount = record.amount;
      await tx.updateCharge(record);
      await this.emit(tx, "charge.paid", {
        charge_id: record.id,
        amount: record.amount,
      });
      return record;
    });
    return this.toCharge(charge);
  }

  async capture(input: {
    chargeId: string;
    amount: Cents;
    split: SplitRule[];
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    this.assertPositive(input.amount);
    assertValidSplit(input.amount, input.split);

    const charge = await this.store.transaction(async (tx) => {
      await this.assertRecipientsExist(tx, input.split);
      await this.idempotent(
        tx,
        "capture",
        input.idempotencyKey,
        { chargeId: input.chargeId, amount: input.amount, split: input.split },
        async () => {
          const record = await this.mustFindCharge(tx, input.chargeId);
          if (record.status !== "authorized") {
            throw new GatewayInvalidOperationError(
              `Captura exige autorização: ${record.status}`,
            );
          }
          if (input.amount > record.amount) {
            throw new GatewayInvalidOperationError(
              "Captura maior que o valor autorizado",
            );
          }
          // Captura parcial: o restante da reserva é liberado.
          record.status = "paid";
          record.capturedAmount = input.amount;
          record.split = input.split;
          await tx.updateCharge(record);
          await this.emit(tx, "charge.paid", {
            charge_id: record.id,
            amount: input.amount,
          });
          return record.id;
        },
      );
      return this.mustFindCharge(tx, input.chargeId);
    });
    return this.toCharge(charge);
  }

  async cancel(input: {
    chargeId: string;
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    const charge = await this.store.transaction(async (tx) => {
      await this.idempotent(
        tx,
        "cancel",
        input.idempotencyKey,
        { chargeId: input.chargeId },
        async () => {
          const record = await this.mustFindCharge(tx, input.chargeId);
          if (record.status !== "authorized") {
            throw new GatewayInvalidOperationError(
              `Cancelamento exige autorização: ${record.status}`,
            );
          }
          record.status = "canceled";
          await tx.updateCharge(record);
          await this.emit(tx, "charge.canceled", { charge_id: record.id });
          return record.id;
        },
      );
      return this.mustFindCharge(tx, input.chargeId);
    });
    return this.toCharge(charge);
  }

  async refund(input: {
    chargeId: string;
    amount: Cents;
    split?: RefundSplitRule[];
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    this.assertPositive(input.amount);
    const refundSplit = this.capabilities.nativeSplit
      ? (input.split ?? [])
      : [];

    const charge = await this.store.transaction(async (tx) => {
      await this.idempotent(
        tx,
        "refund",
        input.idempotencyKey,
        { chargeId: input.chargeId, amount: input.amount, split: refundSplit },
        async () => {
          const record = await this.mustFindCharge(tx, input.chargeId);
          if (
            record.status !== "paid" &&
            record.status !== "partially_refunded"
          ) {
            throw new GatewayInvalidOperationError(
              `Estorno exige cobrança paga: ${record.status}`,
            );
          }
          const refundable = subtract(
            record.capturedAmount,
            record.refundedAmount,
          );
          if (input.amount > refundable) {
            throw new GatewayInvalidOperationError(
              "Estorno maior que o saldo da cobrança",
            );
          }
          // Split nativo: cada vendedor devolve no máximo o que recebeu.
          const fromSellers = add(
            cents(0),
            ...refundSplit.map((rule) => rule.amount),
          );
          const unknown = refundSplit.find(
            (rule) =>
              !record.split?.some(
                (part) =>
                  part.recipientId === rule.recipientId &&
                  part.amount >= rule.amount,
              ),
          );
          if (fromSellers > input.amount || unknown) {
            throw new GatewayInvalidOperationError(
              "Split do estorno fora do split da cobrança",
            );
          }
          record.refundedAmount = add(record.refundedAmount, input.amount);
          record.status =
            record.refundedAmount === record.capturedAmount
              ? "refunded"
              : "partially_refunded";
          await tx.updateCharge(record);
          await this.emit(tx, "charge.refunded", {
            charge_id: record.id,
            amount: input.amount,
          });
          return record.id;
        },
      );
      return this.mustFindCharge(tx, input.chargeId);
    });
    return this.toCharge(charge);
  }

  async transfer(input: {
    recipientId: string;
    amount: Cents;
    idempotencyKey: string;
  }): Promise<GatewayTransfer> {
    this.assertPositive(input.amount);

    return this.store.transaction(async (tx) => {
      if (!(await tx.recipientExists(input.recipientId))) {
        throw new GatewayNotFoundError(
          `Recebedor não encontrado: ${input.recipientId}`,
        );
      }
      const { resourceId } = await this.idempotent(
        tx,
        "transfer",
        input.idempotencyKey,
        { recipientId: input.recipientId, amount: input.amount },
        async () => {
          const id = this.newId("tr_fake");
          // A transferência nasce pendente e o resultado chega depois, por
          // webhook. Recebedor bloqueado simula a conta bancária recusada.
          await tx.insertTransfer({
            id,
            recipientId: input.recipientId,
            amount: input.amount,
            status: "pending",
          });
          const blocked = input.recipientId.endsWith(
            FAKE_BLOCKED_RECIPIENT_SUFFIX,
          );
          await this.emit(tx, blocked ? "transfer.failed" : "transfer.paid", {
            transfer_id: id,
            amount: input.amount,
          });
          return id;
        },
      );
      const transfer = await tx.findTransfer(resourceId);
      if (!transfer)
        throw new GatewayNotFoundError(
          `Transferência não encontrada: ${resourceId}`,
        );
      return { ...transfer };
    });
  }

  async getCharge(chargeId: string): Promise<GatewayCharge> {
    const charge = await this.store.transaction((tx) =>
      this.mustFindCharge(tx, chargeId),
    );
    return this.toCharge(charge);
  }

  parseWebhook(webhook: IncomingWebhook): GatewayEvent {
    const header = webhook.headers[FAKE_SIGNATURE_HEADER];
    const signature = Array.isArray(header) ? header[0] : header;
    const nowSeconds = Math.floor(this.now().getTime() / 1000);
    if (
      !isValidSignature(
        this.options.webhookSecret,
        webhook.rawBody,
        signature,
        nowSeconds,
      )
    ) {
      throw new InvalidWebhookError("Assinatura do webhook inválida");
    }

    let event: FakeWireEvent;
    try {
      event = JSON.parse(webhook.rawBody) as FakeWireEvent;
    } catch {
      throw new InvalidWebhookError("Corpo do webhook não é JSON");
    }
    return toGatewayEvent(event);
  }

  private async idempotent(
    tx: FakeGatewayTx,
    operation: string,
    key: string,
    request: unknown,
    create: () => Promise<string>,
  ): Promise<{ resourceId: string; created: boolean }> {
    if (!key)
      throw new GatewayInvalidOperationError(
        "Chave de idempotência obrigatória",
      );
    const requestHash = createHash("sha256")
      .update(JSON.stringify(request))
      .digest("hex");

    const existing = await tx.findIdempotencyKey(operation, key);
    if (existing) {
      if (existing.requestHash !== requestHash) {
        throw new IdempotencyConflictError(
          `Chave reutilizada com outros dados: ${operation}`,
        );
      }
      return { resourceId: existing.resourceId, created: false };
    }
    const resourceId = await create();
    await tx.saveIdempotencyKey(operation, key, requestHash, resourceId);
    return { resourceId, created: true };
  }

  private async emit(
    tx: FakeGatewayTx,
    type: string,
    data: FakeWireEvent["data"],
  ): Promise<void> {
    const id = this.newId("evt_fake");
    const occurredAt = this.now();
    await tx.insertEvent({
      id,
      type,
      payload: { id, type, occurred_at: occurredAt.toISOString(), data },
      createdAt: occurredAt,
      deliveredAt: null,
    });
  }

  private async assertRecipientsExist(
    tx: FakeGatewayTx,
    split: readonly SplitRule[],
  ) {
    for (const rule of split) {
      if (!(await tx.recipientExists(rule.recipientId))) {
        throw new GatewayNotFoundError(
          `Recebedor não encontrado: ${rule.recipientId}`,
        );
      }
    }
  }

  private async mustFindCharge(
    tx: FakeGatewayTx,
    id: string,
  ): Promise<FakeChargeRecord> {
    const charge = await tx.findCharge(id);
    if (!charge)
      throw new GatewayNotFoundError(`Cobrança não encontrada: ${id}`);
    return charge;
  }

  private assertPositive(amount: Cents): void {
    if (amount <= 0)
      throw new GatewayInvalidOperationError("Valor deve ser maior que zero");
  }

  private emptyCharge(
    id: string,
    method: FakeChargeRecord["method"],
    amount: Cents,
  ): FakeChargeRecord {
    return {
      id,
      method,
      status: "pending",
      amount,
      capturedAmount: cents(0),
      refundedAmount: cents(0),
      failureReason: null,
      split: null,
      pixQrCode: null,
      pixExpiresAt: null,
    };
  }

  private toCharge(record: FakeChargeRecord): GatewayCharge {
    return {
      id: record.id,
      method: record.method,
      status: record.status,
      amount: record.amount,
      capturedAmount: record.capturedAmount,
      refundedAmount: record.refundedAmount,
      failureReason: record.failureReason,
      pix:
        record.pixQrCode && record.pixExpiresAt
          ? { qrCode: record.pixQrCode, expiresAt: record.pixExpiresAt }
          : null,
    };
  }
}

function toGatewayEvent(event: FakeWireEvent): GatewayEvent {
  const occurredAt = new Date(event.occurred_at);
  if (
    typeof event.id !== "string" ||
    Number.isNaN(occurredAt.getTime()) ||
    !event.data
  ) {
    throw new InvalidWebhookError("Evento malformado");
  }
  const {
    charge_id: chargeId,
    transfer_id: transferId,
    amount,
    reason,
  } = event.data;
  const base = { id: event.id, occurredAt };

  switch (event.type) {
    case "charge.paid":
    case "charge.refunded":
      if (!chargeId || amount === undefined) break;
      return { ...base, type: event.type, chargeId, amount: cents(amount) };
    case "charge.payment_failed":
      if (!chargeId) break;
      return { ...base, type: event.type, chargeId, reason: reason ?? null };
    case "charge.canceled":
      if (!chargeId) break;
      return { ...base, type: event.type, chargeId };
    case "transfer.paid":
    case "transfer.failed":
      if (!transferId) break;
      return { ...base, type: event.type, transferId };
  }
  throw new InvalidWebhookError(
    `Evento desconhecido ou incompleto: ${event.type}`,
  );
}
