import type { CartQuote } from "@/lib/api";
import { formatMoney, formatPercent, SHIPPING_LABELS } from "@/lib/format";
import { sellerLook } from "@/lib/catalog-look";
import { AmountRow, Card, displayClass } from "../ui";

/**
 * Resumo com o total e a divisão por vendedor: quanto fica com a plataforma
 * (comissão) e quanto vai para cada loja, como o split vai na cobrança.
 */
export function OrderSummary({ quote }: { quote: CartQuote }) {
  return (
    <Card
      as="aside"
      aria-label="Resumo do pedido"
      className="flex flex-col gap-4"
    >
      <h2 className={`${displayClass} text-xl font-semibold`}>Resumo</h2>

      {quote.packages.map((pkg) => (
        <div
          key={pkg.sellerId}
          className="flex flex-col gap-2 border-b border-(--border) pb-4 last:border-b-0 last:pb-0"
        >
          <h3 className="flex items-center gap-2 font-semibold">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full"
              style={{ background: sellerLook(pkg.sellerId).color }}
            />
            {pkg.sellerName}
          </h3>
          <dl className="flex flex-col gap-1">
            <AmountRow label="Produtos" value={formatMoney(pkg.itemsCents)} />
            <AmountRow
              label={`Frete (${SHIPPING_LABELS[pkg.shippingService] ?? pkg.shippingService})`}
              value={
                pkg.shippingCents === 0
                  ? "Grátis"
                  : formatMoney(pkg.shippingCents)
              }
            />
            {pkg.discountCents > 0 ? (
              <AmountRow
                label="Desconto"
                value={`− ${formatMoney(pkg.discountCents)}`}
              />
            ) : null}
            <AmountRow
              label="Subtotal"
              value={formatMoney(pkg.totalCents)}
              strong
            />
          </dl>
          <details className="text-sm">
            <summary className="font-medium text-(--accent)">
              Como este valor é dividido
            </summary>
            <dl className="mt-2 flex flex-col gap-1 rounded-xl bg-(--surface-muted) p-3">
              <AmountRow
                label={`Plataforma (comissão de ${formatPercent(pkg.split.commissionBps)})`}
                value={formatMoney(pkg.split.platformCents)}
              />
              <AmountRow
                label={`${pkg.sellerName} recebe`}
                value={formatMoney(pkg.split.sellerCents)}
              />
            </dl>
          </details>
        </div>
      ))}

      <dl className="-mx-4 -mb-4 flex flex-col gap-1 rounded-b-2xl border-t border-(--border) bg-(--surface-muted) px-4 py-4 sm:-mx-6 sm:-mb-6 sm:px-6">
        <AmountRow label="Produtos" value={formatMoney(quote.itemsCents)} />
        <AmountRow
          label="Frete"
          value={
            quote.shippingCents === 0
              ? "Grátis"
              : formatMoney(quote.shippingCents)
          }
        />
        {quote.discountCents > 0 ? (
          <AmountRow
            label={`Cupom ${quote.coupon?.code ?? ""}`}
            value={`− ${formatMoney(quote.discountCents)}`}
          />
        ) : null}
        <AmountRow label="Total" value={formatMoney(quote.totalCents)} strong />
      </dl>
    </Card>
  );
}
