"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { useCart } from "@/lib/cart-store";
import { BagIcon, BrandMark, CartIcon, StoreIcon } from "./icons";

function isActive(pathname: string | null, href: string): boolean {
  if (pathname === null) return false;
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

const linkClass =
  "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-full px-2.5 text-sm sm:px-3 font-medium hover:bg-(--surface-muted) aria-[current=page]:text-(--accent)";

function NavLinks({ pathname }: { pathname: string | null }) {
  const count = useCart().reduce((total, item) => total + item.quantity, 0);
  const cartActive = isActive(pathname, "/checkout");
  return (
    <ul className="flex items-center gap-1 sm:gap-2">
      <li className="hidden sm:block">
        <Link
          href="/"
          aria-current={isActive(pathname, "/") ? "page" : undefined}
          className={linkClass}
        >
          Loja
        </Link>
      </li>
      <li>
        <Link
          href="/pedidos"
          aria-current={isActive(pathname, "/pedidos") ? "page" : undefined}
          className={linkClass}
        >
          <BagIcon className="size-5" />
          <span className="sr-only sm:not-sr-only">Meus pedidos</span>
        </Link>
      </li>
      <li>
        <Link
          href="/vendedor"
          aria-current={isActive(pathname, "/vendedor") ? "page" : undefined}
          className={linkClass}
        >
          <StoreIcon className="size-5" />
          <span className="sr-only sm:not-sr-only">Painel do vendedor</span>
        </Link>
      </li>
      <li>
        <Link
          href="/checkout"
          aria-current={cartActive ? "page" : undefined}
          className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-sm font-semibold transition-colors sm:px-4 ${
            cartActive
              ? "border-(--accent) bg-(--accent-soft) text-(--accent)"
              : "border-(--border-strong) hover:bg-(--surface-muted)"
          }`}
        >
          <CartIcon className="size-5" />
          <span className="sr-only sm:not-sr-only">Carrinho</span>
          {count > 0 ? (
            <span
              className="min-w-6 rounded-full bg-(--accent) px-1.5 text-center text-xs leading-6 text-(--accent-text) tabular-nums"
              aria-label={`${count} ${count === 1 ? "item" : "itens"}`}
            >
              {count}
            </span>
          ) : null}
        </Link>
      </li>
    </ul>
  );
}

/** A rota atual só é conhecida no navegador em rotas dinâmicas. */
function ActiveNavLinks() {
  return <NavLinks pathname={usePathname()} />;
}

export function SiteHeader() {
  return (
    <header className="border-b border-(--border) bg-(--surface)">
      <nav
        aria-label="Principal"
        className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3"
      >
        <Link
          href="/"
          className="flex min-h-11 items-center gap-2.5 rounded-full pr-2"
        >
          <BrandMark className="size-9 shrink-0" />
          <span className="flex flex-col leading-tight">
            <span className="whitespace-nowrap font-display text-base font-semibold tracking-tight sm:text-xl">
              Feira Colaborativa
            </span>
            <span className="hidden text-xs text-(--text-muted) sm:block">
              Pequenos produtores, um carrinho só
            </span>
          </span>
        </Link>
        <Suspense fallback={<NavLinks pathname={null} />}>
          <ActiveNavLinks />
        </Suspense>
      </nav>
    </header>
  );
}
