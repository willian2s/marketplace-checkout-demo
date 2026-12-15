"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { OrderView } from "@/lib/api";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  label,
  ORDER_STATUS_LABELS,
  PAYMENT_LABELS,
  PAYOUT_STATUS_LABELS,
  SHIPPING_LABELS,
  SUB_ORDER_STATUS_LABELS,
} from "@/lib/format";
import { sellerLook } from "@/lib/catalog-look";
import { useCatalog } from "@/lib/use-catalog";
import { ArrowRightIcon } from "../icons";
import { ProductArt } from "../product-art";
import {
  Alert,
  AmountRow,
  Badge,
  buttonClass,
  Card,
  displayClass,
} from "../ui";
import { EventTimeline } from "./event-timeline";
import { OrderProgress } from "./order-progress";
import { PixPanel } from "./pix-panel";

const POLL_MS = 3_000;
/** Pedido nestes estados não muda mais sozinho: para de consultar. */
const FINAL = new Set(["canceled", "payment_failed", "refunded"]);

function statusTone(status: string) {
  if (["payment_failed", "canceled"].includes(status)) return "danger";
  if (["captured", "paid", "settled"].includes(status)) return "success";
  if (["partially_refunded", "refunded"].includes(status)) return "warning";
  return "info";
}

/** Acompanhamento do pedido, com o estado de cada subpedido. */
export function OrderTracking() {
  const { orderId } = useParams<{ orderId: string }>();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const { sellers } = useCatalog();
  /** Itens do pedido trazem só o nome: a ilustração vem do catálogo. */
  const productIdByName = new Map(
    (sellers ?? []).flatMap((seller) =>
      seller.products.map((product) => [
        `${seller.id}:${product.name}`,
        product.id,
      ]),
    ),
  );

  const load = useCallback(async () => {
    try {
      setOrder(await api.order(orderId));
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Não foi possível carregar o pedido.",
      );
    }
  }, [orderId]);

  const final = order ? FINAL.has(order.status) : false;
  useEffect(() => {
    if (final) return;
    let timer: ReturnType<typeof setTimeout>;
    let cancelled = false;
    async function tick(): Promise<void> {
      await load();
      if (!cancelled) timer = setTimeout(tick, POLL_MS);
    }
    void tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [load, final]);

  async function simulatePixPayment(): Promise<void> {
    setPaying(true);
    try {
      setOrder(await api.payPix(orderId));
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Não foi possível pagar o Pix.",
      );
    } finally {
      setPaying(false);
    }
  }

  if (!order) {
    return error ? (
      <Alert tone="danger">{error}</Alert>
    ) : (
      <p role="status">Carregando pedido…</p>
    );
  }

  const waitingPix =
    order.paymentMethod === "pix" && order.status === "pending_payment";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-5 rounded-3xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow) sm:p-8">
        <div className="flex flex-col gap-2">
          <p className="text-sm font-semibold uppercase tracking-wider text-(--accent)">
            Pedido recebido
          </p>
          <h1 className={`${displayClass} text-3xl font-semibold sm:text-4xl`}>
            Pedido {order.id.slice(0, 8)}
          </h1>
          <div className="flex flex-wrap items-center gap-2" aria-live="polite">
            <Badge tone={statusTone(order.status)}>
              {label(ORDER_STATUS_LABELS, order.status)}
            </Badge>
            <span className="text-sm text-(--text-muted)">
              {label(PAYMENT_LABELS, order.paymentMethod)} ·{" "}
              {formatMoney(order.totalCents)} · criado em{" "}
              {formatDateTime(order.createdAt)}
            </span>
          </div>
        </div>
        <OrderProgress order={order} />
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {order.status === "authorized" ? (
          <Alert>
            O valor está reservado no cartão. A cobrança acontece quando todos
            os vendedores responderem
            {order.acceptanceDeadline
              ? ` (prazo: ${formatDateTime(order.acceptanceDeadline)})`
              : ""}
            . Na demonstração, você responde no lugar de cada vendedor pelos
            botões abaixo.
          </Alert>
        ) : null}
        {order.status === "payment_failed" ? (
          <Alert tone="danger">Pagamento recusado. Nada foi cobrado.</Alert>
        ) : null}
      </div>

      {waitingPix && order.pix ? (
        <PixPanel
          qrCode={order.pix.qrCode}
          expiresAt={order.pix.expiresAt}
          gateway={order.gateway}
          onSimulatePayment={simulatePixPayment}
          paying={paying}
        />
      ) : null}

      <div className="grid gap-8 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-4">
          <h2 className={`${displayClass} text-2xl font-semibold`}>
            Por vendedor
          </h2>
          {order.subOrders.map((subOrder) => (
            <Card
              key={subOrder.id}
              as="article"
              className="flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-3 font-semibold">
                  <span
                    aria-hidden="true"
                    className="flex size-10 items-center justify-center rounded-full font-display text-sm font-semibold"
                    style={{
                      background: sellerLook(subOrder.sellerId).soft,
                      color: sellerLook(subOrder.sellerId).color,
                    }}
                  >
                    {sellerLook(subOrder.sellerId).initials}
                  </span>
                  {subOrder.sellerName}
                </h3>
                <Badge
                  tone={
                    subOrder.status === "accepted"
                      ? "success"
                      : ["declined", "expired", "canceled"].includes(
                            subOrder.status,
                          )
                        ? "danger"
                        : "info"
                  }
                >
                  {label(SUB_ORDER_STATUS_LABELS, subOrder.status)}
                </Badge>
              </div>
              <ul className="flex flex-col gap-2 text-sm">
                {subOrder.items.map((item) => {
                  const productId = productIdByName.get(
                    `${subOrder.sellerId}:${item.name}`,
                  );
                  return (
                    <li key={item.name} className="flex items-center gap-3">
                      {productId ? (
                        <ProductArt
                          productId={productId}
                          color={sellerLook(subOrder.sellerId).color}
                          soft={sellerLook(subOrder.sellerId).soft}
                          className="size-12 shrink-0 rounded-lg"
                        />
                      ) : null}
                      <span>
                        {item.quantity} × {item.name}
                      </span>
                    </li>
                  );
                })}
              </ul>
              <dl className="flex flex-col gap-1 rounded-xl bg-(--surface-muted) p-3">
                <AmountRow
                  label="Produtos"
                  value={formatMoney(subOrder.itemsCents)}
                />
                <AmountRow
                  label={`Frete (${label(SHIPPING_LABELS, subOrder.shippingService)})`}
                  value={formatMoney(subOrder.shippingCents)}
                />
                {subOrder.discountCents > 0 ? (
                  <AmountRow
                    label="Desconto"
                    value={`− ${formatMoney(subOrder.discountCents)}`}
                  />
                ) : null}
                <AmountRow
                  label="Total"
                  value={formatMoney(subOrder.totalCents)}
                  strong
                />
                <AmountRow
                  label="Plataforma"
                  value={formatMoney(subOrder.platformCents)}
                  muted
                />
                <AmountRow
                  label="Vendedor"
                  value={formatMoney(subOrder.sellerCents)}
                  muted
                />
                {subOrder.refundedCents > 0 ? (
                  <AmountRow
                    label="Estornado"
                    value={formatMoney(subOrder.refundedCents)}
                  />
                ) : null}
              </dl>
              <Link
                href={`/vendedor?vendedor=${subOrder.sellerId}&pedido=${order.id}`}
                className={`${buttonClass(
                  subOrder.status === "awaiting_acceptance"
                    ? "primary"
                    : "secondary",
                )} self-start`}
              >
                {subOrder.status === "awaiting_acceptance"
                  ? `Responder como ${subOrder.sellerName}`
                  : `Ver no painel de ${subOrder.sellerName}`}
                <ArrowRightIcon className="size-4" aria-hidden="true" />
              </Link>
              <p className="text-xs text-(--text-muted)">
                {subOrder.deliveredAt
                  ? `Entregue em ${formatDate(subOrder.deliveredAt)}`
                  : subOrder.shippedAt
                    ? `Enviado em ${formatDate(subOrder.shippedAt)}`
                    : null}
                {subOrder.payout
                  ? ` · ${label(PAYOUT_STATUS_LABELS, subOrder.payout.status)} (${formatMoney(subOrder.payout.amountCents)})`
                  : subOrder.payoutAvailableAt
                    ? ` · Repasse ao vendedor a partir de ${formatDate(subOrder.payoutAvailableAt)}`
                    : null}
              </p>
            </Card>
          ))}
        </div>
        <div className="flex flex-col gap-4">
          <Card className="flex flex-col gap-3">
            <h2 className="font-semibold">Pagamento</h2>
            <dl className="flex flex-col gap-1">
              <AmountRow
                label="Total do pedido"
                value={formatMoney(order.totalCents)}
                strong
              />
              <AmountRow
                label="Cobrado"
                value={formatMoney(order.capturedCents)}
              />
              <AmountRow
                label="Estornado"
                value={formatMoney(order.refundedCents)}
              />
            </dl>
          </Card>
          <EventTimeline events={order.events} />
        </div>
      </div>
    </div>
  );
}
