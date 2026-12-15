import Link from "next/link";
import { REPOSITORY_URL, SITE_URL } from "@/lib/config";

/** Faixa fixa no topo: deixa claro que nada aqui é cobrança de verdade. */
export function DemoBanner() {
  return (
    <div className="sticky top-0 z-20 bg-(--banner-bg) px-4 py-1.5 text-center text-xs text-(--banner-text) sm:text-sm">
      <strong>Demonstração. Nenhum pagamento é real.</strong>{" "}
      <span>Não use dados pessoais nem cartões reais.</span>{" "}
      {/* No celular a faixa fixa ficaria alta demais; lá, o pedido explica. */}
      <span className="hidden sm:inline">
        Você faz os dois papéis: compra na loja e responde no{" "}
        <Link href="/vendedor" className="underline underline-offset-2">
          painel do vendedor
        </Link>
        .{" "}
      </span>
      <a
        href={REPOSITORY_URL}
        className="underline underline-offset-2"
        target="_blank"
        rel="noreferrer"
      >
        Código no GitHub
      </a>
      {" · "}
      <a
        href={`${SITE_URL}/?utm_source=checkout-demo`}
        className="underline underline-offset-2"
        target="_blank"
        rel="noreferrer"
      >
        MWConsulting
      </a>
    </div>
  );
}
