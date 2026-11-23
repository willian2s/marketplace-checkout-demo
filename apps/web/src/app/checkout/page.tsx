import type { Metadata } from "next";
import { ApiGate } from "@/components/api-gate";
import { Checkout } from "@/components/checkout/checkout";

export const metadata: Metadata = { title: "Checkout" };

export default function CheckoutPage() {
  return (
    <ApiGate>
      <Checkout />
    </ApiGate>
  );
}
