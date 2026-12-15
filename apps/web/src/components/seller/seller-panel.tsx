"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, newIdempotencyKey } from "@/lib/api";
import type { SellerSubOrder } from "@/lib/api";
import {
  formatDate,
  formatDateTime,
  formatMoney,
  label,
  PAYOUT_STATUS_LABELS,
  SHIPPING_LABELS,
  SUB_ORDER_STATUS_LABELS,
} from "@/lib/format";
import { useCatalog } from "@/lib/use-catalog";
import { sellerLook } from "@/lib/catalog-look";
import { ProductArt } from "../product-art";
import { Alert, AmountRow, Badge, Button, Card, displayClass } from "../ui";

const POLL_MS = 5_000;
const CHARGED = new Set(["captured", "paid", "settled", "partially_refunded"]);
const ACTIVE_PAYOUT = new Set(["transfer_requested", "transferred"]);

type Action = "accept" | "decline" | "ship" | "deliver" | "payout";

/**
 * Painel do vendedor, sem login: o vendedor é escolhido numa lista. Num
 * sistema real, quem é o vendedor vem da sessão.
 */
export function SellerPanel() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { sellers } = useCatalog();
  const sellerId = searchParams.get("vendedor") ?? sellers?.[0]?.id ?? null;
  const seller = sellers?.find((item) => item.id === sellerId) ?? null;
  /** Pedido de onde o comprador veio (`?pedido=`): aparece primeiro, destacado. */
  const highlightedOrderId = searchParams.get("pedido");

  const [subOrders, setSubOrders] = useState<SellerSubOrder[] | null>(null);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    if (!sellerId) return;
    try {
      setSubOrders(await api.sellerSubOrders(sellerId));
      setLoadedFor(sellerId);
    } catch (err) {
      setMessage({
        tone: "danger",
        text:
          err instanceof ApiError
            ? err.message
            : "Não foi possível carregar os pedidos.",
      });
    }
  }, [sellerId]);

  useEffect(() => {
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
  }, [load]);

  async function run(subOrder: SellerSubOrder, action: Action): Promise<void> {
    if (!sellerId) return;
    setBusy(`${subOrder.id}:${action}`);
    setMessage(null);
    try {
      if (action === "deliver") await api.deliver(subOrder.id);
      else if (action === "payout") {
        await api.requestPayout(subOrder.id, newIdempotencyKey("payout"));
      } else await api.respond(sellerId, subOrder.id, action);
      const done: Record<Action, string> = {
        accept: "Pedido aceito.",
        decline: "Pedido recusado. O valor desta loja volta ao comprador.",
        ship: "Envio informado.",
        deliver: "Entrega confirmada. Começam os 7 dias de arrependimento.",
        payout: "Repasse pedido. A confirmação chega por webhook.",
      };
      setMessage({ tone: "success", text: done[action] });
      await load();
    } catch (err) {
      setMessage({
        tone: "danger",
        text: err instanceof ApiError ? err.message : "A ação falhou.",
      });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className={`${displayClass} text-3xl font-semibold sm:text-4xl`}>
            Painel do vendedor
          </h1>
          <p className="max-w-3xl text-(--text-muted)">
            Aceite ou recuse os pedidos da loja. A cobrança só acontece quando
            todos os vendedores do pedido respondem; a recusa devolve ao
            comprador a parte desta loja.
          </p>
        </div>
        <nav aria-label="Lojas" className="flex flex-wrap gap-2">
          {sellers?.map((item) => {
            const active = item.id === sellerId;
            const look = sellerLook(item.id);
            return (
              <Link
                key={item.id}
                href={`${pathname}?vendedor=${item.id}`}
                aria-current={active ? "page" : undefined}
                className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors ${
                  active
                    ? "border-(--text) bg-(--text) text-(--bg)"
                    : "border-(--border-strong) bg-(--surface) hover:bg-(--surface-muted)"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="size-2.5 rounded-full"
                  style={{ background: look.color }}
                />
                {item.name}
              </Link>
            );
          })}
        </nav>
        {seller ? (
          <SellerHeader
            sellerId={seller.id}
            name={seller.name}
            subOrders={loadedFor === seller.id ? subOrders : null}
          />
        ) : null}
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      </div>

      {subOrders === null || loadedFor !== sellerId ? (
        <p role="status">Carregando pedidos…</p>
      ) : subOrders.length === 0 ? (
        <p className="text-(--text-muted)">
          Nenhum pedido para {seller?.name ?? "esta loja"} ainda.{" "}
          <Link href="/" className="underline">
            Faça uma compra
          </Link>{" "}
          com produtos dela.
        </p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {[...subOrders]
            .sort(
              (a, b) =>
                Number(b.orderId === highlightedOrderId) -
                Number(a.orderId === highlightedOrderId),
            )
            .map((subOrder) => {
              const highlighted = subOrder.orderId === highlightedOrderId;
              const charged = CHARGED.has(subOrder.orderStatus);
              const payoutOpen =
                subOrder.payoutAvailableAt !== null &&
                new Date(subOrder.payoutAvailableAt) <= new Date();
              const isBusy = (action: Action) =>
                busy === `${subOrder.id}:${action}`;
              return (
                <li key={subOrder.id}>
                  <Card
                    as="article"
                    className={`flex h-full flex-col gap-3 ${
                      highlighted
                        ? "ring-2 ring-(--accent) ring-offset-2 ring-offset-(--bg)"
                        : ""
                    }`}
                    aria-current={highlighted ? "true" : undefined}
                  >
                    {highlighted ? (
                      <p className="self-start rounded-full bg-(--accent-soft) px-3 py-1 text-xs font-semibold text-(--accent)">
                        Pedido que você acabou de fazer
                      </p>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-medium">
                        <Link
                          href={`/pedidos/${subOrder.orderId}`}
                          className="underline underline-offset-2"
                        >
                          Pedido {subOrder.orderId.slice(0, 8)}
                        </Link>
                      </h2>
                      <Badge
                        tone={
                          subOrder.status === "accepted"
                            ? "success"
                            : subOrder.status === "awaiting_acceptance"
                              ? "warning"
                              : subOrder.status === "awaiting_payment"
                                ? "info"
                                : "danger"
                        }
                      >
                        {label(SUB_ORDER_STATUS_LABELS, subOrder.status)}
                      </Badge>
                    </div>
                    <ul className="flex flex-col gap-2 text-sm">
                      {subOrder.items.map((item) => {
                        const product = seller?.products.find(
                          (candidate) => candidate.name === item.name,
                        );
                        const look = sellerLook(sellerId ?? "");
                        return (
                          <li
                            key={item.name}
                            className="flex items-center gap-3"
                          >
                            {product ? (
                              <ProductArt
                                productId={product.id}
                                color={look.color}
                                soft={look.soft}
                                className="size-11 shrink-0 rounded-lg"
                              />
                            ) : null}
                            <span>
                              {item.quantity} × {item.name}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    <dl className="flex flex-col gap-1">
                      <AmountRow
                        label={`Frete (${label(SHIPPING_LABELS, subOrder.shippingService)})`}
                        value={formatMoney(subOrder.shippingCents)}
                      />
                      <AmountRow
                        label="Você recebe"
                        value={formatMoney(subOrder.sellerCents)}
                        strong
                      />
                      {subOrder.refundedSellerCents > 0 ? (
                        <AmountRow
                          label="Estornado da sua parte"
                          value={`− ${formatMoney(subOrder.refundedSellerCents)}`}
                        />
                      ) : null}
                    </dl>
                    <p className="text-xs text-(--text-muted)">
                      {[
                        subOrder.status === "awaiting_acceptance" &&
                        subOrder.acceptanceDeadline
                          ? `Responda até ${formatDateTime(subOrder.acceptanceDeadline)}`
                          : null,
                        subOrder.deliveredAt
                          ? `Entregue em ${formatDate(subOrder.deliveredAt)}`
                          : subOrder.shippedAt
                            ? `Enviado em ${formatDate(subOrder.shippedAt)}`
                            : null,
                        subOrder.payoutBySplit
                          ? charged
                            ? "Recebe pelo split da cobrança, direto na carteira"
                            : null
                          : subOrder.payout
                            ? label(
                                PAYOUT_STATUS_LABELS,
                                subOrder.payout.status,
                              )
                            : subOrder.payoutAvailableAt
                              ? `Repasse liberado a partir de ${formatDate(subOrder.payoutAvailableAt)}`
                              : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>

                    <div className="mt-auto flex flex-wrap gap-2">
                      {subOrder.status === "awaiting_acceptance" ? (
                        <>
                          <Button
                            onClick={() => run(subOrder, "accept")}
                            disabled={busy !== null}
                          >
                            {isBusy("accept") ? "Aceitando…" : "Aceitar"}
                          </Button>
                          <Button
                            variant="danger"
                            onClick={() => run(subOrder, "decline")}
                            disabled={busy !== null}
                          >
                            {isBusy("decline") ? "Recusando…" : "Recusar"}
                          </Button>
                        </>
                      ) : null}
                      {subOrder.status === "accepted" &&
                      charged &&
                      !subOrder.shippedAt ? (
                        <Button
                          variant="secondary"
                          onClick={() => run(subOrder, "ship")}
                          disabled={busy !== null}
                        >
                          Informar envio
                        </Button>
                      ) : null}
                      {subOrder.shippedAt && !subOrder.deliveredAt ? (
                        <Button
                          variant="secondary"
                          onClick={() => run(subOrder, "deliver")}
                          disabled={busy !== null}
                        >
                          Simular entrega
                        </Button>
                      ) : null}
                      {payoutOpen &&
                      !(
                        subOrder.payout &&
                        ACTIVE_PAYOUT.has(subOrder.payout.status)
                      ) ? (
                        <Button
                          onClick={() => run(subOrder, "payout")}
                          disabled={busy !== null}
                        >
                          Pedir repasse
                        </Button>
                      ) : null}
                    </div>
                  </Card>
                </li>
              );
            })}
        </ul>
      )}
    </div>
  );
}

const COUNTED = new Set(["accepted"]);

/** Loja escolhida: quem é e como estão os pedidos dela. */
function SellerHeader({
  sellerId,
  name,
  subOrders,
}: {
  sellerId: string;
  name: string;
  subOrders: SellerSubOrder[] | null;
}) {
  const look = sellerLook(sellerId);
  const waiting = subOrders?.filter(
    (subOrder) => subOrder.status === "awaiting_acceptance",
  ).length;
  const accepted = subOrders?.filter((subOrder) =>
    COUNTED.has(subOrder.status),
  );
  const receivable = accepted?.reduce(
    (total, subOrder) =>
      total + subOrder.sellerCents - subOrder.refundedSellerCents,
    0,
  );
  const stats = [
    { label: "Aguardando resposta", value: waiting?.toString() },
    { label: "Pedidos aceitos", value: accepted?.length.toString() },
    {
      label: "A receber",
      value: receivable === undefined ? undefined : formatMoney(receivable),
    },
  ];
  return (
    <div
      className="flex flex-col gap-5 rounded-3xl p-5 sm:flex-row sm:items-center sm:p-6"
      style={{ background: look.soft }}
    >
      <div className="flex flex-1 items-center gap-4">
        <span
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-(--surface) font-display text-lg font-semibold"
          style={{ color: look.color }}
        >
          {look.initials}
        </span>
        <div className="flex flex-col gap-0.5">
          <p className={`${displayClass} text-2xl font-semibold`}>{name}</p>
          <p className="text-sm text-(--text-muted)">{look.tagline}</p>
        </div>
      </div>
      <dl className="grid grid-cols-3 gap-3 sm:w-auto">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="flex min-w-24 flex-col gap-0.5 rounded-2xl bg-(--surface) px-4 py-3"
          >
            <dt className="text-xs text-(--text-muted)">{stat.label}</dt>
            <dd className="text-lg font-semibold tabular-nums">
              {stat.value ?? "…"}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
