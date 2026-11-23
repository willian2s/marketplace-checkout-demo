"use client";

import Link from "next/link";
import { cart, useCart } from "@/lib/cart-store";
import { formatMoney } from "@/lib/format";
import { useCatalog } from "@/lib/use-catalog";
import { Alert, Badge, Button, Card } from "./ui";

/** Vitrine: produtos agrupados por vendedor, com o resumo do carrinho. */
export function Storefront() {
  const { sellers, error } = useCatalog();
  const items = useCart();
  const quantities = new Map(
    items.map((item) => [item.productId, item.quantity]),
  );
  const count = items.reduce((total, item) => total + item.quantity, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold sm:text-3xl">
          Produtos de vários vendedores, um pagamento só
        </h1>
        <p className="max-w-3xl text-(--text-muted)">
          Monte um carrinho com itens de mais de uma loja. No checkout, cada
          vendedor tem o próprio frete, o pagamento é dividido entre a
          plataforma e os vendedores (split) e o cartão só é cobrado depois que
          cada um aceita o pedido.
        </p>
      </div>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!sellers && !error ? <p role="status">Carregando produtos…</p> : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_18rem]">
        <div className="flex flex-col gap-6">
          {sellers?.map((seller) => (
            <section
              key={seller.id}
              aria-labelledby={`seller-${seller.id}`}
              className="flex flex-col gap-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id={`seller-${seller.id}`}
                  className="text-xl font-semibold"
                >
                  {seller.name}
                </h2>
                {seller.freeShippingThresholdCents !== null ? (
                  <Badge tone="success">
                    Frete grátis a partir de{" "}
                    {formatMoney(seller.freeShippingThresholdCents)}
                  </Badge>
                ) : null}
                <Badge tone={seller.acceptsPix ? "info" : "warning"}>
                  {seller.acceptsPix ? "Cartão ou Pix" : "Só cartão"}
                </Badge>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">
                {seller.products.map((product) => {
                  const inCart = quantities.get(product.id) ?? 0;
                  return (
                    <li key={product.id}>
                      <Card as="article" className="flex h-full flex-col gap-3">
                        <div className="flex flex-1 flex-col gap-1">
                          <h3 className="font-medium">{product.name}</h3>
                          <p className="text-lg font-semibold tabular-nums">
                            {formatMoney(product.priceCents)}
                          </p>
                          <p className="text-xs text-(--text-muted)">
                            {product.weightGrams.toLocaleString("pt-BR")} g
                          </p>
                        </div>
                        <Button
                          onClick={() => cart.add(product.id)}
                          aria-label={`Adicionar ${product.name} ao carrinho`}
                        >
                          {inCart > 0
                            ? `Adicionar mais (${inCart} no carrinho)`
                            : "Adicionar ao carrinho"}
                        </Button>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>

        <aside
          aria-label="Resumo do carrinho"
          className="lg:sticky lg:top-16 lg:self-start"
        >
          <Card className="flex flex-col gap-3">
            <h2 className="text-lg font-semibold">Carrinho</h2>
            {count === 0 ? (
              <p className="text-sm text-(--text-muted)">
                Nenhum item ainda. Experimente produtos de duas lojas.
              </p>
            ) : (
              <>
                <p className="text-sm" role="status">
                  {count} {count === 1 ? "item" : "itens"} no carrinho
                </p>
                <Link
                  href="/checkout"
                  className="inline-flex min-h-11 items-center justify-center rounded-md bg-(--accent) px-4 py-2 text-sm font-medium text-(--accent-text) hover:bg-(--accent-hover)"
                >
                  Ir para o checkout
                </Link>
              </>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
