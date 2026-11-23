import { ApiGate } from "@/components/api-gate";
import { Storefront } from "@/components/storefront";

export default function HomePage() {
  return (
    <ApiGate>
      <Storefront />
    </ApiGate>
  );
}
