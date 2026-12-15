import type { OrderView } from "@/lib/api";
import { eventLabel, formatDateTime, formatMoney } from "@/lib/format";
import { Card, displayClass } from "../ui";

function detail(data: Record<string, unknown> | null): string | null {
  if (!data) return null;
  const parts: string[] = [];
  if (typeof data.amount === "number") parts.push(formatMoney(data.amount));
  if (typeof data.eventType === "string") parts.push(String(data.eventType));
  if (typeof data.eventId === "string") parts.push(String(data.eventId));
  if (typeof data.reason === "string") parts.push(String(data.reason));
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * O que aconteceu por trás do pedido: autorização, aceites, captura,
 * webhooks recebidos e os repetidos que foram ignorados.
 */
export function EventTimeline({ events }: { events: OrderView["events"] }) {
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className={`${displayClass} text-xl font-semibold`}>
          Linha do tempo
        </h2>
        <p className="text-xs text-(--text-muted)">
          O que aconteceu por trás do pedido, com o nome técnico de cada evento.
        </p>
      </div>
      <ol className="flex flex-col gap-4 border-l-2 border-(--border) pl-5">
        {events.map((event, index) => {
          const extra = detail(event.data);
          return (
            <li
              key={`${event.type}-${index}`}
              className="relative flex flex-col before:absolute before:-left-[1.6rem] before:top-1.5 before:size-2.5 before:rounded-full before:border-2 before:border-(--surface) before:bg-(--accent)"
            >
              <span className="font-medium">{eventLabel(event.type)}</span>
              <span className="text-xs text-(--text-muted)">
                <time dateTime={event.createdAt}>
                  {formatDateTime(event.createdAt)}
                </time>
                {" · "}
                <code>{event.type}</code>
                {extra ? ` · ${extra}` : null}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
