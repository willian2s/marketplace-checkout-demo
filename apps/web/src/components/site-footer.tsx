import Link from "next/link";
import { REPOSITORY_URL, SITE_URL } from "@/lib/config";
import { BrandMark } from "./icons";

const linkClass = "hover:text-(--accent) underline-offset-4 hover:underline";

/** Rodapé: o que é a demonstração e para onde ir depois. */
export function SiteFooter() {
  return (
    <footer className="mt-12 border-t border-(--border) bg-(--surface)">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-[1.4fr_1fr_1fr]">
        <div className="flex flex-col gap-3">
          <p className="flex items-center gap-2 font-display text-lg font-semibold">
            <BrandMark className="size-7" />
            Feira Colaborativa
          </p>
          <p className="max-w-sm text-sm text-(--text-muted)">
            Loja fictícia para demonstrar o checkout de um marketplace: um
            pagamento dividido entre a plataforma e cada vendedor, cobrado só
            depois do aceite.
          </p>
        </div>
        <div className="flex flex-col gap-2 text-sm">
          <p className="font-semibold">Na demonstração</p>
          <Link href="/" className={linkClass}>
            Loja
          </Link>
          <Link href="/checkout" className={linkClass}>
            Carrinho
          </Link>
          <Link href="/pedidos" className={linkClass}>
            Meus pedidos
          </Link>
          <Link href="/vendedor" className={linkClass}>
            Painel do vendedor
          </Link>
        </div>
        <div className="flex flex-col gap-2 text-sm">
          <p className="font-semibold">Por trás</p>
          <a href={REPOSITORY_URL} className={linkClass}>
            Código no GitHub
          </a>
          <a
            href={`${SITE_URL}/?utm_source=checkout-demo&utm_medium=footer`}
            className={linkClass}
          >
            Feito pela MWConsulting
          </a>
        </div>
      </div>
      <p className="border-t border-(--border) px-4 py-4 text-center text-xs text-(--text-muted)">
        Nenhum pagamento é real. Os pedidos da demonstração são apagados todo
        dia.
      </p>
    </footer>
  );
}
