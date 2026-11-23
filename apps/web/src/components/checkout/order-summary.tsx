import type { CartQuote } from "@/lib/api";
import { formatMoney, formatPercent, SHIPPING_LABELS } from "@/lib/format";
import { AmountRow, Card } from "../ui";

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
      <h2 className="text-lg font-semibold">Resumo</h2>

      {quote.packages.map((pkg) => (
        <div
          key={pkg.sellerId}
          className="flex flex-col gap-2 border-b border-(--border) pb-4 last:border-b-0 last:pb-0"
        >
          <h3 className="font-medium">{pkg.sellerName}</h3>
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
            <summary className="cursor-pointer text-(--accent)">
              Como este valor é dividido
            </summary>
            <dl className="mt-2 flex flex-col gap-1 rounded-md bg-(--surface-muted) p-3">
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

      <dl className="flex flex-col gap-1 border-t border-(--border) pt-4">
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
