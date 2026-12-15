"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
import { Alert, AmountRow, Badge, Button, Card, inputClass } from "../ui";

const POLL_MS = 5_000;
const CHARGED = new Set(["captured", "paid", "settled", "partially_refunded"]);
const ACTIVE_PAYOUT = new Set(["transfer_requested", "transferred"]);

type Action = "accept" | "decline" | "ship" | "deliver" | "payout";

/**
 * Painel do vendedor, sem login: o vendedor é escolhido numa lista. Num
 * sistema real, quem é o vendedor vem da sessão.
 */
export function SellerPanel() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { sellers } = useCatalog();
  const sellerId = searchParams.get("vendedor") ?? sellers?.[0]?.id ?? null;
  const seller = sellers?.find((item) => item.id === sellerId) ?? null;
  /** Pedido de onde o comprador veio (`?pedido=`): aparece primeiro, destacado. */
  const highlightedOrderId = searchParams.get("pedido");

  const [subOrders, setSubOrders] = useState<SellerSubOrder[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  const load = useCallback(async () => {
    if (!sellerId) return;
    try {
      setSubOrders(await api.sellerSubOrders(sellerId));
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
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold">Painel do vendedor</h1>
        <p className="max-w-3xl text-(--text-muted)">
          Aceite ou recuse os pedidos da loja. A cobrança só acontece quando
          todos os vendedores do pedido respondem; a recusa devolve ao comprador
          a parte desta loja.
        </p>
        <div className="flex max-w-sm flex-col gap-1">
          <label htmlFor="seller" className="text-sm font-medium">
            Vendedor
          </label>
          <select
            id="seller"
            className={inputClass}
            value={sellerId ?? ""}
            onChange={(event) => {
              const params = new URLSearchParams(searchParams.toString());
              params.set("vendedor", event.target.value);
              setSubOrders(null);
              router.replace(`${pathname}?${params.toString()}`);
            }}
          >
            {sellers?.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      </div>

      {subOrders === null ? (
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
                      highlighted ? "ring-2 ring-(--accent)" : ""
                    }`}
                    aria-current={highlighted ? "true" : undefined}
                  >
                    {highlighted ? (
                      <p className="text-sm font-medium text-(--accent)">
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
                              : "danger"
                        }
                      >
                        {label(SUB_ORDER_STATUS_LABELS, subOrder.status)}
                      </Badge>
                    </div>
                    <ul className="text-sm">
                      {subOrder.items.map((item) => (
                        <li key={item.name}>
                          {item.quantity} × {item.name}
                        </li>
                      ))}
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
                      {subOrder.status === "awaiting_acceptance" &&
                      subOrder.acceptanceDeadline
                        ? `Responda até ${formatDateTime(subOrder.acceptanceDeadline)}`
                        : null}
                      {subOrder.deliveredAt
                        ? `Entregue em ${formatDate(subOrder.deliveredAt)}`
                        : subOrder.shippedAt
                          ? `Enviado em ${formatDate(subOrder.shippedAt)}`
                          : null}
                      {subOrder.payoutBySplit
                        ? charged
                          ? " · Recebe pelo split da cobrança, direto na carteira"
                          : null
                        : subOrder.payout
                          ? ` · ${label(PAYOUT_STATUS_LABELS, subOrder.payout.status)}`
                          : subOrder.payoutAvailableAt
                            ? ` · Repasse liberado a partir de ${formatDate(subOrder.payoutAvailableAt)}`
                            : null}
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
