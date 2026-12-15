import type { CardEncryptionKey } from "@checkout-demo/shared";
import { API_URL } from "./config";

/** Formato dos dados que a API devolve (`apps/api`), só o que as telas usam. */

export type PaymentMethod = "credit_card" | "pix";
export type ShippingService = "economy" | "express";

export interface CatalogSeller {
  id: string;
  name: string;
  freeShippingThresholdCents: number | null;
  acceptsPix: boolean;
  products: {
    id: string;
    name: string;
    priceCents: number;
    weightGrams: number;
  }[];
}

export interface ShippingOption {
  service: ShippingService;
  priceCents: number;
  deliveryDays: number;
  free: boolean;
}

export interface CartPackage {
  sellerId: string;
  sellerName: string;
  acceptsPix: boolean;
  lines: {
    productId: string;
    name: string;
    unitPriceCents: number;
    quantity: number;
  }[];
  itemsCents: number;
  shippingService: ShippingService;
  shippingCents: number;
  shippingDays: number;
  shippingOptions: ShippingOption[];
  discountCents: number;
  totalCents: number;
  split: { commissionBps: number; platformCents: number; sellerCents: number };
}

export interface CartQuote {
  quote: { id: string; expiresAt: string };
  itemsCents: number;
  shippingCents: number;
  discountCents: number;
  totalCents: number;
  coupon: { code: string; sponsor: "platform" | "seller" } | null;
  paymentMethods: PaymentMethod[];
  packages: CartPackage[];
}

export interface Payout {
  id: string;
  status: string;
  amountCents: number;
  transferredAt: string | null;
}

/** Gateway dos pedidos novos, dito pela API (`GET /checkout/config`). */
export interface CheckoutConfig {
  gateway: "fake" | "asaas";
  /** Chave para cifrar o cartão no navegador (Asaas); nula no gateway falso. */
  cardEncryptionKey: CardEncryptionKey | null;
}

export interface OrderView {
  id: string;
  status: string;
  gateway: string;
  paymentMethod: PaymentMethod;
  totalCents: number;
  capturedCents: number;
  refundedCents: number;
  couponCode: string | null;
  discountCents: number;
  failureReason: string | null;
  pix: { qrCode: string; expiresAt: string } | null;
  acceptanceDeadline: string | null;
  createdAt: string;
  subOrders: {
    id: string;
    sellerId: string;
    sellerName: string;
    status: string;
    itemsCents: number;
    shippingService: ShippingService;
    shippingCents: number;
    discountCents: number;
    totalCents: number;
    commissionBps: number;
    platformCents: number;
    sellerCents: number;
    refundedCents: number;
    shippedAt: string | null;
    deliveredAt: string | null;
    /** O vendedor recebe pelo split da cobrança (Asaas): sem repasse a pedir. */
    payoutBySplit: boolean;
    payoutAvailableAt: string | null;
    payout: Payout | null;
    items: { name: string; quantity: number; unitPriceCents: number }[];
  }[];
  refunds: { id: string; status: string; amountCents: number }[];
  events: {
    type: string;
    data: Record<string, unknown> | null;
    createdAt: string;
  }[];
}

export interface SellerSubOrder {
  id: string;
  orderId: string;
  orderStatus: string;
  status: string;
  acceptanceDeadline: string | null;
  itemsCents: number;
  shippingService: ShippingService;
  shippingCents: number;
  discountCents: number;
  sellerCents: number;
  refundedSellerCents: number;
  shippedAt: string | null;
  deliveredAt: string | null;
  payoutBySplit: boolean;
  payoutAvailableAt: string | null;
  payout: Payout | null;
  items: { name: string; quantity: number }[];
}

export interface CartInput {
  items: { productId: string; quantity: number }[];
  shipping: {
    zipCode: string;
    services?: Record<string, ShippingService>;
    quoteId?: string;
  };
  couponCode?: string;
}

/** Erro da API com a mensagem para o comprador (`code` nas regras de negócio). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code: string | null,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const NETWORK_MESSAGE =
  "Não foi possível falar com a API. Confira a conexão e tente de novo.";

async function request<T>(
  path: string,
  init: {
    method?: "GET" | "POST";
    body?: unknown;
    idempotencyKey?: string;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (init.body !== undefined) headers["content-type"] = "application/json";
  if (init.idempotencyKey) headers["idempotency-key"] = init.idempotencyKey;

  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, NETWORK_MESSAGE, "network");
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const body = (payload ?? {}) as { message?: unknown; code?: unknown };
    const message = Array.isArray(body.message)
      ? body.message.join("; ")
      : typeof body.message === "string"
        ? body.message
        : "Algo deu errado. Tente de novo.";
    throw new ApiError(
      response.status,
      message,
      typeof body.code === "string" ? body.code : null,
    );
  }
  return payload as T;
}

/** Chave de idempotência: repetir a mesma ação com ela não cobra de novo. */
export function newIdempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

export const api = {
  health: () => request<{ status: string }>("/health"),
  catalog: () => request<CatalogSeller[]>("/catalog"),
  checkoutConfig: () => request<CheckoutConfig>("/checkout/config"),
  quote: (input: CartInput) =>
    request<CartQuote>("/cart/quote", { method: "POST", body: input }),
  createOrder: (
    input: CartInput & {
      paymentMethod: PaymentMethod;
      cardToken?: string;
      buyerEmail: string;
    },
    idempotencyKey: string,
  ) =>
    request<OrderView>("/orders", {
      method: "POST",
      body: input,
      idempotencyKey,
    }),
  order: (orderId: string) =>
    request<OrderView>(`/orders/${encodeURIComponent(orderId)}`),
  payPix: (orderId: string) =>
    request<OrderView>(`/demo/orders/${encodeURIComponent(orderId)}/pay-pix`, {
      method: "POST",
    }),
  sellerSubOrders: (sellerId: string) =>
    request<SellerSubOrder[]>(
      `/sellers/${encodeURIComponent(sellerId)}/sub-orders`,
    ),
  respond: (
    sellerId: string,
    subOrderId: string,
    action: "accept" | "decline" | "ship",
  ) =>
    request<OrderView>(
      `/sellers/${encodeURIComponent(sellerId)}/sub-orders/${encodeURIComponent(subOrderId)}/${action}`,
      { method: "POST" },
    ),
  deliver: (subOrderId: string) =>
    request<OrderView>(
      `/demo/sub-orders/${encodeURIComponent(subOrderId)}/deliver`,
      { method: "POST" },
    ),
  requestPayout: (subOrderId: string, idempotencyKey: string) =>
    request<Payout>(`/sub-orders/${encodeURIComponent(subOrderId)}/payout`, {
      method: "POST",
      idempotencyKey,
    }),
};
