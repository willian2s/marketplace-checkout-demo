import type { OrderView } from "@/lib/api";
import { CheckIcon } from "../icons";

type StepState = "done" | "current" | "upcoming" | "error";

const AFTER_RESPONSE = new Set([
  "captured",
  "paid",
  "settled",
  "partially_refunded",
  "refunded",
]);

/** Etapas do pedido, deduzidas do estado do pedido e dos subpedidos. */
export function orderSteps(
  order: OrderView,
): { label: string; state: StepState }[] {
  const failed = order.status === "payment_failed";
  const waitingPayment = order.status === "pending_payment";
  const paymentDone = !failed && !waitingPayment;
  const responded = order.subOrders.every(
    (subOrder) =>
      !["awaiting_acceptance", "awaiting_payment"].includes(subOrder.status),
  );
  const canceled = order.status === "canceled";
  const finished = responded && (AFTER_RESPONSE.has(order.status) || canceled);

  return [
    { label: "Pedido feito", state: "done" },
    {
      label: failed ? "Pagamento recusado" : "Pagamento",
      state: failed ? "error" : paymentDone ? "done" : "current",
    },
    {
      label: "Resposta das lojas",
      state: !paymentDone ? "upcoming" : responded ? "done" : "current",
    },
    {
      label: canceled ? "Cancelado" : "Cobrança concluída",
      state: canceled ? "error" : finished ? "done" : "upcoming",
    },
  ];
}

const DOT: Record<StepState, string> = {
  done: "bg-(--success) text-(--surface) border-(--success)",
  current: "bg-(--surface) text-(--accent) border-(--accent)",
  upcoming: "bg-(--surface) text-(--text-muted) border-(--border-strong)",
  error: "bg-(--danger) text-(--surface) border-(--danger)",
};

const STATE_LABEL: Record<StepState, string> = {
  done: "concluída",
  current: "em andamento",
  upcoming: "a seguir",
  error: "não concluída",
};

export function OrderProgress({ order }: { order: OrderView }) {
  const steps = orderSteps(order);
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label="Etapas do pedido">
      {steps.map((step, index) => (
        <li
          key={step.label}
          className="flex flex-col items-center gap-2 text-center"
        >
          <div className="flex w-full items-center">
            <span
              aria-hidden="true"
              className={`h-0.5 flex-1 ${index === 0 ? "opacity-0" : steps[index - 1]?.state === "done" ? "bg-(--success)" : "bg-(--border-strong)"}`}
            />
            <span
              aria-hidden="true"
              className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-semibold ${DOT[step.state]}`}
            >
              {step.state === "done" ? (
                <CheckIcon className="size-4" />
              ) : step.state === "error" ? (
                "!"
              ) : (
                index + 1
              )}
            </span>
            <span
              aria-hidden="true"
              className={`h-0.5 flex-1 ${index === steps.length - 1 ? "opacity-0" : step.state === "done" ? "bg-(--success)" : "bg-(--border-strong)"}`}
            />
          </div>
          <span
            className={`text-xs sm:text-sm ${step.state === "upcoming" ? "text-(--text-muted)" : "font-medium"}`}
          >
            {step.label}
            <span className="sr-only">: {STATE_LABEL[step.state]}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
