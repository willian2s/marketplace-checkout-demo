import type { Metadata } from "next";
import { ApiGate } from "@/components/api-gate";
import { MyOrders } from "@/components/order/my-orders";

export const metadata: Metadata = { title: "Meus pedidos" };

export default function MyOrdersPage() {
  return (
    <ApiGate>
      <MyOrders />
    </ApiGate>
  );
}
