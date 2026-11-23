import type { Metadata } from "next";
import { Suspense } from "react";
import { ApiGate } from "@/components/api-gate";
import { SellerPanel } from "@/components/seller/seller-panel";

export const metadata: Metadata = { title: "Painel do vendedor" };

/** O vendedor escolhido fica na URL (`?vendedor=`), por isso o `Suspense`. */
export default function SellerPage() {
  return (
    <Suspense fallback={<p role="status">Carregando painel…</p>}>
      <ApiGate>
        <SellerPanel />
      </ApiGate>
    </Suspense>
  );
}
