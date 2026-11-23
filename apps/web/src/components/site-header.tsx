"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { useCart } from "@/lib/cart-store";

const LINKS = [
  { href: "/", label: "Loja" },
  { href: "/checkout", label: "Carrinho" },
  { href: "/vendedor", label: "Painel do vendedor" },
] as const;

function NavLinks({ pathname }: { pathname: string | null }) {
  const count = useCart().reduce((total, item) => total + item.quantity, 0);
  return (
    <ul className="flex flex-wrap gap-1 text-sm">
      {LINKS.map((link) => {
        const active =
          pathname !== null &&
          (link.href === "/"
            ? pathname === "/"
            : pathname.startsWith(link.href));
        return (
          <li key={link.href}>
            <Link
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 items-center rounded-md px-3 hover:bg-(--surface-muted) ${active ? "font-semibold text-(--accent)" : ""}`}
            >
              {link.label}
              {link.href === "/checkout" && count > 0 ? (
                <span
                  className="ml-1 rounded-full bg-(--accent) px-2 text-xs text-(--accent-text)"
                  aria-label={`${count} ${count === 1 ? "item" : "itens"}`}
                >
                  {count}
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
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
        className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3"
      >
        <Link href="/" className="text-lg font-semibold">
          Feira Colaborativa
        </Link>
        <Suspense fallback={<NavLinks pathname={null} />}>
          <ActiveNavLinks />
        </Suspense>
      </nav>
    </header>
  );
}
