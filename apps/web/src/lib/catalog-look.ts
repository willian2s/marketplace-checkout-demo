/**
 * Apresentação das lojas e produtos do seed, só no checkout: descrição,
 * cidade e cor de cada loja. Preço, frete e regras vêm sempre da API; isto
 * aqui é só a vitrine. Loja ou produto fora do seed usa o padrão.
 */
export interface SellerLook {
  tagline: string;
  city: string;
  initials: string;
  /** Variáveis CSS de `globals.css` (`--store-*`). */
  color: string;
  soft: string;
}

const DEFAULT_LOOK: SellerLook = {
  tagline: "Loja parceira da feira.",
  city: "Brasil",
  initials: "?",
  color: "var(--accent)",
  soft: "var(--accent-soft)",
};

const SELLER_LOOKS: Record<string, SellerLook> = {
  "seller-aurora": {
    tagline: "Roupas e bolsas de algodão orgânico, estampadas à mão.",
    city: "São Paulo, SP",
    initials: "AA",
    color: "var(--store-aurora)",
    soft: "var(--store-aurora-soft)",
  },
  "seller-ipe": {
    tagline: "Cerâmica e iluminação feitas em pequenos lotes.",
    city: "Belo Horizonte, MG",
    initials: "CI",
    color: "var(--store-ipe)",
    soft: "var(--store-ipe-soft)",
  },
  "seller-rio-doce": {
    tagline: "Livros usados escolhidos um a um, e o que acompanha a leitura.",
    city: "Curitiba, PR",
    initials: "RD",
    color: "var(--store-rio)",
    soft: "var(--store-rio-soft)",
  },
};

const PRODUCT_DESCRIPTIONS: Record<string, string> = {
  "prod-camiseta": "Malha leve, corte reto, tingimento natural.",
  "prod-ecobag": "Lona crua com estampa em serigrafia.",
  "prod-caneca": "Esmalte feito no ateliê, 300 ml.",
  "prod-luminaria": "Cúpula de cerâmica e braço articulado.",
  "prod-livro": "Edição usada em bom estado, escolhida pelo sebo.",
  "prod-marcador": "Três marcadores de papel artesanal.",
};

export function sellerLook(sellerId: string): SellerLook {
  return SELLER_LOOKS[sellerId] ?? DEFAULT_LOOK;
}

export function productDescription(productId: string): string | null {
  return PRODUCT_DESCRIPTIONS[productId] ?? null;
}
