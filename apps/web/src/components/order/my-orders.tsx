"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError, type OrderView } from "@/lib/api";
import { sellerLook } from "@/lib/catalog-look";
import {
  formatDateTime,
  formatMoney,
  label,
  ORDER_STATUS_LABELS,
  orderStatusTone,
  PAYMENT_LABELS,
} from "@/lib/format";
import { orderHistory, useOrderHistory } from "@/lib/order-history";
import { ArrowRightIcon, BagIcon } from "../icons";
import { Alert, Badge, buttonClass, Card, displayClass } from "../ui";

type Loaded = { key: string; orders: OrderView[]; failed: boolean };

/** Pedidos feitos neste navegador, buscados um a um na API. */
export function MyOrders() {
  const ids = useOrderHistory();
  const key = ids.join(",");
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (ids.length === 0) return;
    let active = true;
    void Promise.allSettled(ids.map((id) => api.order(id))).then((results) => {
      if (!active) return;
      const gone: string[] = [];
      const orders: OrderView[] = [];
      let failed = false;
      results.forEach((result, index) => {
        if (result.status === "fulfilled") orders.push(result.value);
        else if (
          result.reason instanceof ApiError &&
          result.reason.status === 404
        )
          gone.push(ids[index] ?? "");
        else failed = true;
      });
      setLoaded({
        key: ids.filter((id) => !gone.includes(id)).join(","),
        orders,
        failed,
      });
      orderHistory.remove(gone);
    });
    return () => {
      active = false;
    };
    // `key` resume a lista: refaz a busca só quando ela muda.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const header = (
    <div className="flex flex-col gap-2">
      <h1 className={`${displayClass} text-3xl font-semibold sm:text-4xl`}>
        Meus pedidos
      </h1>
      <p className="max-w-2xl text-(--text-muted)">
        Os pedidos feitos neste navegador. A demonstração não tem login: a lista
        fica guardada aqui, e os pedidos são apagados todo dia.
      </p>
    </div>
  );

  if (ids.length === 0) {
    return (
      <div className="flex flex-col gap-8">
        {header}
        <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-8 text-center">
          <span className="flex size-16 items-center justify-center rounded-full bg-(--accent-soft) text-(--accent)">
            <BagIcon className="size-8" />
          </span>
          <h2 className={`${displayClass} text-2xl font-semibold`}>
            Nenhum pedido por aqui
          </h2>
          <p className="text-(--text-muted)">
            Monte um carrinho com produtos de uma ou mais lojas e finalize a
            compra com um cartão de teste ou Pix.
          </p>
          <Link href="/" className={buttonClass("primary")}>
            Ver produtos
            <ArrowRightIcon className="size-4" />
          </Link>
        </div>
      </div>
    );
  }

  if (loaded === null || loaded.key !== key) {
    return (
      <div className="flex flex-col gap-8">
        {header}
        <p role="status" className="text-(--text-muted)">
          Carregando pedidos…
        </p>
      </div>
    );
  }

  const orders = [...loaded.orders].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt),
  );

  return (
    <div className="flex flex-col gap-8">
      {header}
      {loaded.failed ? (
        <Alert tone="danger">
          Não foi possível carregar todos os pedidos. Recarregue a página para
          tentar de novo.
        </Alert>
      ) : null}
      <ul className="flex flex-col gap-4">
        {orders.map((order) => (
          <li key={order.id}>
            <Card className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={`/pedidos/${order.id}`}
                    className="font-display text-xl font-semibold underline-offset-4 hover:underline"
                  >
                    Pedido {order.id.slice(0, 8)}
                  </Link>
                  <Badge tone={orderStatusTone(order.status)}>
                    {label(ORDER_STATUS_LABELS, order.status)}
                  </Badge>
                </div>
                <p className="text-sm text-(--text-muted)">
                  {formatDateTime(order.createdAt)} ·{" "}
                  {label(PAYMENT_LABELS, order.paymentMethod)}
                </p>
                <ul
                  className="flex flex-wrap gap-2"
                  aria-label="Lojas do pedido"
                >
                  {order.subOrders.map((subOrder) => (
                    <li
                      key={subOrder.id}
                      className="inline-flex items-center gap-2 rounded-full bg-(--surface-muted) px-3 py-1 text-xs font-medium"
                    >
                      <span
                        aria-hidden="true"
                        className="size-2 rounded-full"
                        style={{
                          background: sellerLook(subOrder.sellerId).color,
                        }}
                      />
                      {subOrder.sellerName}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex items-center justify-between gap-4 sm:flex-col sm:items-end">
                <p className="text-lg font-semibold tabular-nums">
                  {formatMoney(order.totalCents)}
                </p>
                <Link
                  href={`/pedidos/${order.id}`}
                  className={buttonClass("secondary")}
                  aria-label={`Acompanhar o pedido ${order.id.slice(0, 8)}`}
                >
                  Acompanhar
                  <ArrowRightIcon className="size-4" />
                </Link>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
