import { timingSafeEqual } from "node:crypto";
import { add, cents, ZERO } from "@checkout-demo/shared";
import type { Cents } from "@checkout-demo/shared";
import {
  GatewayInvalidOperationError,
  GatewayUnavailableError,
  InvalidWebhookError,
} from "../../gateway.errors";
import type {
  GatewayCapabilities,
  GatewayCharge,
  GatewayChargeStatus,
  GatewayEvent,
  GatewayTransfer,
  IncomingWebhook,
  PaymentGateway,
  PaymentMethod,
  RefundSplitRule,
  SplitRule,
} from "../../gateway.port";
import { assertValidSplit } from "../../split";
import { AsaasHttp, AsaasRequestError } from "./asaas-http";
import type { AsaasHttpOptions } from "./asaas-http";
import type { CardEncryption } from "./card-encryption";

/**
 * Recebedor da plataforma no Asaas: a conta principal, que fica com o que
 * sobra do split (a comissão, menos as taxas). Não entra na lista de split.
 */
export const ASAAS_PLATFORM_RECIPIENT = "platform";

/** Referência do cliente de teste que paga as cobranças da demonstração. */
const DEMO_CUSTOMER_REFERENCE = "checkout-demo-buyer";

/** O Asaas só aceita estorno parcial no cartão a partir do dia seguinte. */
const PARTIAL_REFUND_NEXT_DAY = "próximo dia";
/** Recusa temporária ("tente novamente em alguns instantes"), ex.: estorno logo após o Pix. */
const TRY_AGAIN = "tente novamente em alguns instantes";
/** Recusa do emissor (na tokenização ou na cobrança). */
const DECLINED = "não autorizada";

/**
 * Comprador de teste. O Asaas exige CPF e endereço do titular do cartão; a
 * demonstração não pede dados reais, então usa um comprador fixo do sandbox.
 * Num checkout real, estes dados vêm do formulário.
 */
export interface AsaasDemoBuyer {
  name: string;
  email: string;
  cpf: string;
  postalCode: string;
  addressNumber: string;
  phone: string;
}

export interface AsaasGatewayOptions extends AsaasHttpOptions {
  /** Token que o Asaas manda no cabeçalho `asaas-access-token` dos webhooks. */
  webhookToken: string;
  cards: CardEncryption;
  buyer: AsaasDemoBuyer;
  now?: () => Date;
}

interface AsaasSplit {
  id: string;
  walletId: string;
  fixedValue: number | null;
  status: string;
}

interface AsaasRefund {
  value: number;
  status: string;
}

export interface AsaasPayment {
  id: string;
  billingType: "CREDIT_CARD" | "PIX" | string;
  status: string;
  value: number;
  externalReference: string | null;
  deleted?: boolean;
  split?: AsaasSplit[] | null;
  refunds?: AsaasRefund[] | null;
}

interface AsaasList<T> {
  data: T[] | null;
}

interface AsaasWebhookBody {
  id: string;
  event: string;
  dateCreated: string;
  payment?: AsaasPayment;
}

/**
 * Adaptador do Asaas (sandbox), decisões 7 a 9 da spec.
 *
 * - Sem captura adiada: o cartão é cobrado na hora, já com o split, e a
 *   recusa do vendedor vira estorno da parte dele (`deferredCapture: false`).
 * - Split nativo: cada vendedor recebe na subconta dele quando o pagamento é
 *   recebido, por `walletId` e `fixedValue`; a conta principal fica com o
 *   restante (`nativeSplit: true`). Não há transferência separada.
 * - Cartão: o navegador manda o envelope cifrado; aqui ele é decifrado só em
 *   memória e tokenizado no Asaas antes da cobrança.
 * - Idempotência sem chave do provedor: a chave da porta vai como
 *   `externalReference`, e toda criação consulta por ela antes. No estorno,
 *   que não guarda referência, o domínio informa quanto já estava estornado.
 */
export class AsaasGateway implements PaymentGateway {
  readonly name = "asaas" as const;
  readonly capabilities: GatewayCapabilities = {
    deferredCapture: false,
    nativeSplit: true,
  };
  private readonly http: AsaasHttp;
  private readonly now: () => Date;
  private customerId: Promise<string> | null = null;

  constructor(private readonly options: AsaasGatewayOptions) {
    this.http = new AsaasHttp(options);
    this.now = options.now ?? (() => new Date());
  }

  /** As subcontas pedem CPF, endereço e renda: são criadas pelo script `asaas:sellers`. */
  createRecipient(): Promise<{ recipientId: string }> {
    return Promise.reject(
      new GatewayInvalidOperationError(
        "No Asaas, o vendedor é uma subconta criada por `npm run asaas:sellers`",
      ),
    );
  }

  /** Cria a subconta de um vendedor e devolve a carteira dela (sem a chave da API da subconta). */
  async createSubaccount(input: {
    name: string;
    email: string;
    cpf: string;
    birthDate: string;
    mobilePhone: string;
    incomeValue: number;
    address: string;
    addressNumber: string;
    province: string;
    postalCode: string;
  }): Promise<{ accountId: string; walletId: string }> {
    const account = await this.http.post<{ id: string; walletId: string }>(
      "/accounts",
      { ...input, cpfCnpj: input.cpf, cpf: undefined },
    );
    return { accountId: account.id, walletId: account.walletId };
  }

  authorizeCard(): Promise<GatewayCharge> {
    return Promise.reject(noDeferredCapture());
  }

  capture(): Promise<GatewayCharge> {
    return Promise.reject(noDeferredCapture());
  }

  cancel(): Promise<GatewayCharge> {
    return Promise.reject(noDeferredCapture());
  }

  async chargeCard(input: {
    cardToken: string;
    amount: Cents;
    split: SplitRule[];
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    assertValidSplit(input.amount, input.split);
    const existing = await this.findByReference(input.idempotencyKey);
    if (existing) return toCharge(existing);

    const card = this.options.cards.decrypt(input.cardToken);
    if (!card) return declined(input, "invalid_card_token");

    const customer = await this.customer();
    const { buyer } = this.options;
    try {
      // Tokeniza e esquece o cartão: daqui em diante, só o token.
      const { creditCardToken } = await this.http.post<{
        creditCardToken: string;
      }>("/creditCard/tokenizeCreditCard", {
        customer,
        creditCard: {
          holderName: card.holderName,
          number: card.number,
          expiryMonth: card.expiryMonth,
          expiryYear: card.expiryYear,
          ccv: card.ccv,
        },
        creditCardHolderInfo: {
          name: buyer.name,
          email: buyer.email,
          cpfCnpj: buyer.cpf,
          postalCode: buyer.postalCode,
          addressNumber: buyer.addressNumber,
          phone: buyer.phone,
        },
        remoteIp: "127.0.0.1",
      });
      const payment = await this.http.post<AsaasPayment>("/payments", {
        customer,
        billingType: "CREDIT_CARD",
        value: toReais(input.amount),
        dueDate: this.today(),
        description: "Pedido da demonstração",
        externalReference: input.idempotencyKey,
        creditCardToken,
        remoteIp: "127.0.0.1",
        split: toAsaasSplit(input.split),
      });
      return toCharge(payment);
    } catch (error) {
      if (error instanceof AsaasRequestError && error.mentions(DECLINED)) {
        return declined(input, "declined_by_issuer");
      }
      throw toGatewayError(error);
    }
  }

  async createPixCharge(input: {
    amount: Cents;
    split: SplitRule[];
    expiresInSeconds: number;
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    assertValidSplit(input.amount, input.split);
    try {
      const payment =
        (await this.findByReference(input.idempotencyKey)) ??
        (await this.http.post<AsaasPayment>("/payments", {
          customer: await this.customer(),
          billingType: "PIX",
          value: toReais(input.amount),
          // O Pix do Asaas vence no fim do dia do vencimento.
          dueDate: this.today(input.expiresInSeconds),
          description: "Pedido da demonstração",
          externalReference: input.idempotencyKey,
          split: toAsaasSplit(input.split),
        }));
      const qr = await this.http.get<{
        payload: string;
        expirationDate: string;
      }>(`/payments/${payment.id}/pixQrCode`);
      return {
        ...toCharge(payment),
        pix: {
          qrCode: qr.payload,
          expiresAt: fromAsaasDateTime(qr.expirationDate),
        },
      };
    } catch (error) {
      throw toGatewayError(error);
    }
  }

  /**
   * Estorno total ou parcial, com a parte de cada vendedor devolvida da
   * subconta dele (`splitRefunds`). O Asaas não guarda referência no estorno
   * do cartão, então a repetição é decidida pelo total: se o Asaas já tem
   * `alreadyRefunded + amount` estornado, este estorno já aconteceu.
   */
  async refund(input: {
    chargeId: string;
    amount: Cents;
    split?: RefundSplitRule[];
    alreadyRefunded?: Cents;
    idempotencyKey: string;
  }): Promise<GatewayCharge> {
    try {
      const payment = await this.payment(input.chargeId);
      const refunded = refundedOf(payment);
      const before = input.alreadyRefunded ?? ZERO;
      if (refunded >= before + input.amount) return toCharge(payment);
      if (refunded !== before) {
        throw new GatewayInvalidOperationError(
          `Estornos no Asaas (${refunded}) diferentes do esperado (${before})`,
        );
      }

      const splitRefunds = (input.split ?? [])
        .filter((rule) => rule.amount > 0)
        .map((rule) => {
          const part = payment.split?.find(
            (candidate) => candidate.walletId === rule.recipientId,
          );
          if (!part) {
            throw new GatewayInvalidOperationError(
              `Carteira fora do split da cobrança: ${rule.recipientId}`,
            );
          }
          return { id: part.id, value: toReais(rule.amount) };
        });
      const updated = await this.http.post<AsaasPayment>(
        `/payments/${input.chargeId}/refund`,
        {
          value: toReais(input.amount),
          description: `Estorno ${input.idempotencyKey}`,
          ...(splitRefunds.length > 0 ? { splitRefunds } : {}),
        },
      );
      return toCharge(updated);
    } catch (error) {
      // No dia da cobrança, o Asaas recusa o estorno parcial do cartão: o
      // estorno fica pendente e é concluído pela tarefa periódica.
      if (
        error instanceof AsaasRequestError &&
        error.mentions(PARTIAL_REFUND_NEXT_DAY)
      ) {
        throw new GatewayUnavailableError(
          "Estorno parcial do cartão só no dia seguinte à cobrança",
        );
      }
      throw toGatewayError(error);
    }
  }

  /** Com split nativo, o vendedor recebe pela própria cobrança. */
  transfer(): Promise<GatewayTransfer> {
    return Promise.reject(
      new GatewayInvalidOperationError(
        "No Asaas, o vendedor recebe pelo split da cobrança",
      ),
    );
  }

  async getCharge(chargeId: string): Promise<GatewayCharge> {
    try {
      return toCharge(await this.payment(chargeId));
    } catch (error) {
      throw toGatewayError(error);
    }
  }

  /** Paga um Pix do sandbox, como o banco do comprador faria (botão "Simular pagamento"). */
  async confirmSandboxPix(chargeId: string): Promise<GatewayCharge> {
    try {
      return toCharge(
        await this.http.post<AsaasPayment>(
          `/sandbox/payment/${chargeId}/confirm`,
        ),
      );
    } catch (error) {
      throw toGatewayError(error);
    }
  }

  parseWebhook(webhook: IncomingWebhook): GatewayEvent | null {
    const token = webhook.headers["asaas-access-token"];
    if (
      typeof token !== "string" ||
      !sameSecret(token, this.options.webhookToken)
    ) {
      throw new InvalidWebhookError("Token do webhook inválido");
    }
    let body: AsaasWebhookBody;
    try {
      body = JSON.parse(webhook.rawBody) as AsaasWebhookBody;
    } catch {
      throw new InvalidWebhookError("Corpo inválido");
    }
    return toGatewayEvent(body);
  }

  /**
   * Pedido de validação de saque (webhook de "mecanismos de segurança"): o
   * Asaas pergunta antes de concluir um estorno Pix, uma transferência etc.
   * Confere o mesmo token dos webhooks; quem decide é a aplicação.
   */
  parseWithdrawalValidation(webhook: IncomingWebhook): WithdrawalValidation {
    const token = webhook.headers["asaas-access-token"];
    if (
      typeof token !== "string" ||
      !sameSecret(token, this.options.webhookToken)
    ) {
      throw new InvalidWebhookError("Token da validação de saque inválido");
    }
    let body: {
      type?: unknown;
      pixRefund?: { id?: unknown; payment?: unknown; value?: unknown };
    };
    try {
      body = JSON.parse(webhook.rawBody) as typeof body;
    } catch {
      throw new InvalidWebhookError("Corpo inválido");
    }
    const type = typeof body.type === "string" ? body.type : "UNKNOWN";
    const refund = body.pixRefund;
    if (
      type === "PIX_REFUND" &&
      typeof refund?.id === "string" &&
      typeof refund.payment === "string" &&
      typeof refund.value === "number"
    ) {
      return {
        type: "pix_refund",
        id: refund.id,
        chargeId: refund.payment,
        amount: fromReais(refund.value),
      };
    }
    return { type: "other", asaasType: type };
  }

  private async payment(chargeId: string): Promise<AsaasPayment> {
    return this.http.get<AsaasPayment>(`/payments/${chargeId}`);
  }

  private async findByReference(
    reference: string,
  ): Promise<AsaasPayment | null> {
    try {
      const list = await this.http.get<AsaasList<AsaasPayment>>(
        `/payments?externalReference=${encodeURIComponent(reference)}`,
      );
      return list.data?.[0] ?? null;
    } catch (error) {
      throw toGatewayError(error);
    }
  }

  /** Cliente de teste da demonstração: procura pela referência e cria se faltar. */
  private customer(): Promise<string> {
    this.customerId ??= (async () => {
      const list = await this.http.get<AsaasList<{ id: string }>>(
        `/customers?externalReference=${DEMO_CUSTOMER_REFERENCE}`,
      );
      const found = list.data?.[0];
      if (found) return found.id;
      const { buyer } = this.options;
      const created = await this.http.post<{ id: string }>("/customers", {
        name: buyer.name,
        email: buyer.email,
        cpfCnpj: buyer.cpf,
        externalReference: DEMO_CUSTOMER_REFERENCE,
        notificationDisabled: true,
      });
      return created.id;
    })().catch((error: unknown) => {
      this.customerId = null;
      throw toGatewayError(error);
    });
    return this.customerId;
  }

  /** Data no fuso de São Paulo, `AAAA-MM-DD`, somando segundos se pedido. */
  private today(plusSeconds = 0): string {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
    }).format(new Date(this.now().getTime() + plusSeconds * 1000));
  }
}

function noDeferredCapture(): Error {
  return new GatewayInvalidOperationError(
    "O Asaas cobra o cartão na hora: sem reserva nem captura adiada",
  );
}

/**
 * Cobrança recusada antes de existir no Asaas (a recusa vem na própria
 * requisição, sem cobrança criada). O id deriva da chave, para o pedido
 * guardar uma referência única.
 */
function declined(
  input: { amount: Cents; idempotencyKey: string },
  reason: string,
): GatewayCharge {
  return {
    id: `declined:${input.idempotencyKey}`,
    method: "credit_card",
    status: "failed",
    amount: input.amount,
    capturedAmount: ZERO,
    refundedAmount: ZERO,
    failureReason: reason,
    pix: null,
  };
}

/** Split do Asaas: só os vendedores, em valor fixo; a conta principal fica com o resto. */
function toAsaasSplit(split: readonly SplitRule[]) {
  return split
    .filter((rule) => rule.recipientId !== ASAAS_PLATFORM_RECIPIENT)
    .map((rule) => ({
      walletId: rule.recipientId,
      fixedValue: toReais(rule.amount),
    }));
}

/** Traduz uma cobrança do Asaas para a da porta. */
export function toCharge(payment: AsaasPayment): GatewayCharge {
  const method: PaymentMethod =
    payment.billingType === "PIX" ? "pix" : "credit_card";
  const amount = fromReais(payment.value);
  const refunded = refundedOf(payment);
  const status = statusOf(payment, refunded, amount);
  return {
    id: payment.id,
    method,
    status,
    amount,
    capturedAmount: ["paid", "partially_refunded", "refunded"].includes(status)
      ? amount
      : ZERO,
    refundedAmount: refunded,
    failureReason:
      status === "failed"
        ? method === "pix"
          ? "pix_expired"
          : "payment_failed"
        : null,
    pix: null,
  };
}

function statusOf(
  payment: AsaasPayment,
  refunded: Cents,
  amount: Cents,
): GatewayChargeStatus {
  if (payment.deleted) return "canceled";
  switch (payment.status) {
    case "PENDING":
    case "AWAITING_RISK_ANALYSIS":
      return "pending";
    case "CONFIRMED":
    case "RECEIVED":
    case "RECEIVED_IN_CASH":
    case "REFUND_REQUESTED":
    case "REFUND_IN_PROGRESS":
    case "REFUNDED":
      if (refunded === 0) return "paid";
      return refunded >= amount ? "refunded" : "partially_refunded";
    default:
      // OVERDUE (Pix vencido), REPROVED_BY_RISK_ANALYSIS e recusas.
      return "failed";
  }
}

/** Soma dos estornos pedidos (os cancelados não contam). */
function refundedOf(payment: AsaasPayment): Cents {
  return add(
    ZERO,
    ...(payment.refunds ?? [])
      .filter((refund) => refund.status !== "CANCELLED")
      .map((refund) => fromReais(refund.value)),
  );
}

/** Traduz um evento do Asaas para a porta; `null` para os que o domínio não usa. */
export function toGatewayEvent(body: AsaasWebhookBody): GatewayEvent | null {
  const payment = body.payment;
  if (!payment) return null;
  const base = {
    id: body.id,
    occurredAt: fromAsaasDateTime(body.dateCreated),
    chargeId: payment.id,
  };
  switch (body.event) {
    // Cartão: confirmado na hora. Pix: recebido. O domínio só usa o do Pix,
    // e um segundo `charge.paid` da mesma cobrança não tem efeito.
    case "PAYMENT_CONFIRMED":
    case "PAYMENT_RECEIVED":
      return { ...base, type: "charge.paid", amount: fromReais(payment.value) };
    case "PAYMENT_OVERDUE":
      return {
        ...base,
        type: "charge.payment_failed",
        reason: payment.billingType === "PIX" ? "pix_expired" : "overdue",
      };
    case "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED":
    case "PAYMENT_REPROVED_BY_RISK_ANALYSIS":
      return {
        ...base,
        type: "charge.payment_failed",
        reason: "declined_by_issuer",
      };
    case "PAYMENT_DELETED":
      return { ...base, type: "charge.canceled" };
    case "PAYMENT_REFUNDED":
    case "PAYMENT_PARTIALLY_REFUNDED":
      return { ...base, type: "charge.refunded", amount: refundedOf(payment) };
    default:
      return null;
  }
}

/** Erros do Asaas para os da porta, que o domínio sabe tratar. */
/** O que o Asaas pede para validar; só estorno Pix é esperado aqui. */
export type WithdrawalValidation =
  | { type: "pix_refund"; id: string; chargeId: string; amount: Cents }
  | { type: "other"; asaasType: string };

export function toGatewayError(error: unknown): unknown {
  if (!(error instanceof AsaasRequestError)) return error;
  if (error.status === 401 || error.status === 403) {
    // Chave errada ou sem permissão: configuração, não estado da cobrança.
    return new Error(`Asaas recusou a chave da API (${error.status})`);
  }
  if (error.mentions(TRY_AGAIN)) {
    return new GatewayUnavailableError(error.message);
  }
  return new GatewayInvalidOperationError(error.message);
}

function sameSecret(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function toReais(amount: Cents): number {
  return Number((amount / 100).toFixed(2));
}

export function fromReais(value: number): Cents {
  return cents(Math.round(value * 100));
}

/** Datas do Asaas vêm sem fuso, no horário de São Paulo (UTC−3, sem horário de verão). */
export function fromAsaasDateTime(value: string): Date {
  const iso = value.includes(" ")
    ? value.replace(" ", "T")
    : `${value}T00:00:00`;
  return new Date(`${iso}-03:00`);
}
