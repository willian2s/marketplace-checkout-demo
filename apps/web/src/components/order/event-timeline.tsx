import type { OrderView } from "@/lib/api";
import { eventLabel, formatDateTime, formatMoney } from "@/lib/format";
import { Card } from "../ui";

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
      <h2 className="text-lg font-semibold">Linha do tempo</h2>
      <ol className="flex flex-col gap-3 border-l-2 border-(--border) pl-4">
        {events.map((event, index) => {
          const extra = detail(event.data);
          return (
            <li key={`${event.type}-${index}`} className="flex flex-col">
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
