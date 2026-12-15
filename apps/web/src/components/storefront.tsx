"use client";

import Link from "next/link";
import { useState } from "react";
import type { CatalogSeller } from "@/lib/api";
import { cart, useCart } from "@/lib/cart-store";
import { productDescription, sellerLook } from "@/lib/catalog-look";
import { formatMoney } from "@/lib/format";
import { useCatalog } from "@/lib/use-catalog";
import {
  ArrowRightIcon,
  CartIcon,
  CheckIcon,
  PinIcon,
  PlusIcon,
  ShieldIcon,
  SplitIcon,
  TruckIcon,
} from "./icons";
import { ProductArt } from "./product-art";
import { Alert, Badge, Button, buttonClass, displayClass } from "./ui";

const PERKS = [
  { icon: TruckIcon, text: "Cada loja com o próprio frete" },
  { icon: SplitIcon, text: "Um pagamento, dividido entre as lojas" },
  { icon: ShieldIcon, text: "Cobrança só depois do aceite" },
];

type Product = CatalogSeller["products"][number] & {
  sellerId: string;
  sellerName: string;
};

/** Vitrine: destaque, filtro por loja, produtos por vendedor e o carrinho. */
export function Storefront() {
  const { sellers, error } = useCatalog();
  const items = useCart();
  const [filter, setFilter] = useState<string | null>(null);

  const products = new Map<string, Product>(
    (sellers ?? []).flatMap((seller) =>
      seller.products.map(
        (product) =>
          [
            product.id,
            { ...product, sellerId: seller.id, sellerName: seller.name },
          ] as const,
      ),
    ),
  );
  const quantities = new Map(
    items.map((item) => [item.productId, item.quantity]),
  );
  const visible = (sellers ?? []).filter(
    (seller) => filter === null || seller.id === filter,
  );

  return (
    <div className="flex flex-col gap-10 pb-24 lg:pb-0">
      <Hero sellers={sellers} />

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {!sellers && !error ? <p role="status">Carregando produtos…</p> : null}

      <div
        id="produtos"
        className="grid scroll-mt-16 gap-8 lg:grid-cols-[1fr_19rem]"
      >
        <div className="flex flex-col gap-10">
          {sellers ? (
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Filtrar por loja"
            >
              {[null, ...sellers.map((seller) => seller.id)].map((id) => {
                const name =
                  id === null
                    ? "Todas as lojas"
                    : sellers.find((seller) => seller.id === id)?.name;
                const active = filter === id;
                return (
                  <button
                    key={id ?? "todas"}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(id)}
                    className={`min-h-10 rounded-full border px-4 text-sm font-medium transition-colors ${
                      active
                        ? "border-(--text) bg-(--text) text-(--bg)"
                        : "border-(--border-strong) bg-(--surface) hover:bg-(--surface-muted)"
                    }`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          ) : null}

          {visible.map((seller) => (
            <SellerSection
              key={seller.id}
              seller={seller}
              quantities={quantities}
            />
          ))}
        </div>

        <CartSidebar items={items} products={products} />
      </div>
    </div>
  );
}

function Hero({ sellers }: { sellers: CatalogSeller[] | null }) {
  const featured = (sellers ?? []).map((seller) => ({
    seller,
    product: seller.products[0],
  }));
  return (
    <section
      aria-labelledby="hero-title"
      className="grid gap-8 overflow-hidden rounded-3xl bg-(--accent-soft) p-6 sm:p-10 lg:grid-cols-[1.15fr_1fr] lg:items-center"
    >
      <div className="flex flex-col gap-5">
        <p className="text-sm font-semibold uppercase tracking-wider text-(--accent)">
          Feira de pequenos produtores
        </p>
        <h1
          id="hero-title"
          className={`${displayClass} text-4xl font-semibold leading-[1.05] sm:text-5xl`}
        >
          Produtos de várias lojas, um pagamento só
        </h1>
        <p className="max-w-xl text-lg text-(--text-muted)">
          Monte um carrinho com itens de mais de uma loja. Cada vendedor envia o
          próprio pacote, e o cartão só é cobrado depois que cada um aceita o
          pedido.
        </p>
        <ul className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:gap-x-5">
          {PERKS.map(({ icon: Icon, text }) => (
            <li key={text} className="flex items-center gap-2 text-sm">
              <Icon className="size-5 text-(--accent)" />
              {text}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <a href="#produtos" className={buttonClass("primary")}>
            Ver produtos
            <ArrowRightIcon className="size-4" />
          </a>
          <details className="group text-sm">
            <summary className="list-none rounded-full px-2 py-2 font-medium text-(--accent) underline underline-offset-4 [&::-webkit-details-marker]:hidden">
              Como a demonstração funciona
            </summary>
            <div className="mt-2 max-w-md rounded-2xl border border-(--border) bg-(--surface) p-4 text-(--text-muted)">
              Nenhum pagamento é real. O valor de cada loja é calculado com a
              comissão da plataforma e vai dividido na mesma cobrança (split).
              Depois de comprar, você responde ao pedido como cada vendedor no{" "}
              <Link href="/vendedor" className="text-(--accent) underline">
                painel do vendedor
              </Link>
              : aceitar cobra a parte daquela loja; recusar devolve.
            </div>
          </details>
        </div>
      </div>
      <div aria-hidden="true" className="hidden grid-cols-2 gap-4 lg:grid">
        {featured.map(({ seller, product }, index) => {
          if (!product) return null;
          const look = sellerLook(seller.id);
          return (
            <ProductArt
              key={seller.id}
              productId={product.id}
              color={look.color}
              soft={look.soft}
              className={`rounded-2xl border border-(--border) shadow-(--shadow) ${
                index === 0 ? "col-span-2 aspect-[2/1]" : "aspect-square"
              }`}
            />
          );
        })}
      </div>
    </section>
  );
}

function SellerSection({
  seller,
  quantities,
}: {
  seller: CatalogSeller;
  quantities: Map<string, number>;
}) {
  const look = sellerLook(seller.id);
  return (
    <section
      aria-labelledby={`seller-${seller.id}`}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center gap-4">
        <span
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full font-display text-lg font-semibold"
          style={{ background: look.soft, color: look.color }}
        >
          {look.initials}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2
            id={`seller-${seller.id}`}
            className={`${displayClass} text-2xl font-semibold`}
          >
            {seller.name}
          </h2>
          <p className="text-sm text-(--text-muted)">{look.tagline}</p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-(--text-muted)">
            <span className="inline-flex items-center gap-1">
              <PinIcon className="size-3.5" />
              {look.city}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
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
      </div>
      <ul className="grid gap-5 sm:grid-cols-2">
        {seller.products.map((product) => {
          const inCart = quantities.get(product.id) ?? 0;
          const description = productDescription(product.id);
          return (
            <li key={product.id}>
              <article className="group flex h-full flex-col overflow-hidden rounded-2xl border border-(--border) bg-(--surface) shadow-(--shadow) transition-shadow hover:border-(--border-strong)">
                <div className="relative">
                  <ProductArt
                    productId={product.id}
                    color={look.color}
                    soft={look.soft}
                    className="aspect-[4/3] transition-transform duration-300 motion-safe:group-hover:scale-[1.02]"
                  />
                  {inCart > 0 ? (
                    <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-(--surface) px-2.5 py-1 text-xs font-semibold shadow-sm">
                      <CheckIcon className="size-3.5 text-(--success)" />
                      {inCart} no carrinho
                    </span>
                  ) : null}
                </div>
                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div className="flex flex-1 flex-col gap-1">
                    <p className="text-xs font-medium text-(--text-muted)">
                      {seller.name}
                    </p>
                    <h3 className="font-semibold leading-snug">
                      {product.name}
                    </h3>
                    {description ? (
                      <p className="text-sm text-(--text-muted)">
                        {description}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-end justify-between gap-2">
                    <p className="text-xl font-semibold tabular-nums">
                      {formatMoney(product.priceCents)}
                    </p>
                    <p className="text-xs text-(--text-muted)">
                      {product.weightGrams.toLocaleString("pt-BR")} g
                    </p>
                  </div>
                  <Button
                    onClick={() => cart.add(product.id)}
                    aria-label={`Adicionar ${product.name} ao carrinho`}
                    variant={inCart > 0 ? "secondary" : "primary"}
                    className="w-full"
                  >
                    <PlusIcon className="size-4" />
                    {inCart > 0 ? "Adicionar mais" : "Adicionar ao carrinho"}
                  </Button>
                </div>
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function CartSidebar({
  items,
  products,
}: {
  items: { productId: string; quantity: number }[];
  products: Map<string, Product>;
}) {
  const count = items.reduce((total, item) => total + item.quantity, 0);
  const subtotal = items.reduce(
    (total, item) =>
      total + (products.get(item.productId)?.priceCents ?? 0) * item.quantity,
    0,
  );
  const storeCount = new Set(
    items.map((item) => products.get(item.productId)?.sellerId),
  ).size;

  return (
    <>
      <aside
        aria-label="Resumo do carrinho"
        className="hidden lg:sticky lg:top-16 lg:block lg:self-start"
      >
        <div className="flex flex-col gap-4 rounded-2xl border border-(--border) bg-(--surface) p-5 shadow-(--shadow)">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <CartIcon className="size-5" />
            Seu carrinho
          </h2>
          {count === 0 ? (
            <p className="text-sm text-(--text-muted)">
              Nenhum item ainda. Experimente produtos de duas lojas para ver o
              pagamento dividido.
            </p>
          ) : (
            <>
              <ul className="flex flex-col gap-3">
                {items.map((item) => {
                  const product = products.get(item.productId);
                  if (!product) return null;
                  const look = sellerLook(product.sellerId);
                  return (
                    <li
                      key={item.productId}
                      className="flex items-center gap-3"
                    >
                      <ProductArt
                        productId={product.id}
                        color={look.color}
                        soft={look.soft}
                        className="size-12 shrink-0 rounded-lg"
                      />
                      <div className="min-w-0 flex-1 text-sm">
                        <p className="truncate font-medium">{product.name}</p>
                        <p className="text-xs text-(--text-muted)">
                          {item.quantity} × {formatMoney(product.priceCents)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="flex flex-col gap-1 border-t border-(--border) pt-3 text-sm">
                <p className="flex justify-between font-semibold">
                  <span>Produtos</span>
                  <span className="tabular-nums">{formatMoney(subtotal)}</span>
                </p>
                <p className="text-xs text-(--text-muted)" role="status">
                  {count} {count === 1 ? "item" : "itens"} de {storeCount}{" "}
                  {storeCount === 1 ? "loja" : "lojas"}. Frete calculado no
                  checkout.
                </p>
              </div>
              <Link href="/checkout" className={buttonClass("primary")}>
                Ir para o checkout
                <ArrowRightIcon className="size-4" />
              </Link>
            </>
          )}
        </div>
      </aside>

      {count > 0 ? (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-(--border) bg-(--surface) px-4 py-3 shadow-[0_-8px_24px_rgb(0_0_0/0.08)] lg:hidden">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <p className="text-sm">
              <span className="font-semibold tabular-nums">
                {formatMoney(subtotal)}
              </span>
              <span className="block text-xs text-(--text-muted)">
                {count} {count === 1 ? "item" : "itens"} · frete no checkout
              </span>
            </p>
            <Link href="/checkout" className={buttonClass("primary")}>
              <CartIcon className="size-4" />
              Ir para o checkout
            </Link>
          </div>
        </div>
      ) : null}
    </>
  );
}
