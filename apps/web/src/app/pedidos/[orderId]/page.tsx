import type { Metadata } from "next";
import { Suspense } from "react";
import { ApiGate } from "@/components/api-gate";
import { OrderTracking } from "@/components/order/order-tracking";

export const metadata: Metadata = { title: "Pedido" };

/** O id vem da URL no navegador (`useParams`), por isso o `Suspense`. */
export default function OrderPage() {
  return (
    <Suspense fallback={<p role="status">Carregando pedido…</p>}>
      <ApiGate>
        <OrderTracking />
      </ApiGate>
    </Suspense>
  );
}
