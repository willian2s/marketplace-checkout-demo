import type { PrismaClient } from "../../generated/prisma/client";

/**
 * Catálogo de demonstração: vendedores, produtos, faixas de frete e cupons
 * fictícios. Aplicado pelo seed (`prisma/seed.ts`) e pela limpeza diária da
 * demonstração; roda de novo sem duplicar (upsert).
 */
const SELLERS = [
  {
    id: "seller-aurora",
    name: "Ateliê Aurora",
    originZipCode: "01310100",
    commissionBps: 1_200,
    freeShippingThresholdCents: 15_000,
    payoutDelayDays: 15,
    acceptsPix: true,
    products: [
      {
        id: "prod-camiseta",
        name: "Camiseta de algodão orgânico",
        priceCents: 8_990,
        weightGrams: 250,
      },
      {
        id: "prod-ecobag",
        name: "Ecobag estampada",
        priceCents: 4_590,
        weightGrams: 150,
      },
    ],
  },
  {
    id: "seller-ipe",
    name: "Casa Ipê",
    originZipCode: "30130010",
    commissionBps: 1_500,
    freeShippingThresholdCents: 25_000,
    payoutDelayDays: 15,
    acceptsPix: true,
    products: [
      {
        id: "prod-caneca",
        name: "Caneca de cerâmica",
        priceCents: 6_490,
        weightGrams: 400,
      },
      {
        id: "prod-luminaria",
        name: "Luminária de mesa",
        priceCents: 18_900,
        weightGrams: 1_800,
      },
    ],
  },
  {
    id: "seller-rio-doce",
    name: "Sebo Rio Doce",
    originZipCode: "80010000",
    commissionBps: 1_000,
    freeShippingThresholdCents: null,
    // Sebo: prazo de liberação maior (D+30), para mostrar que é por vendedor.
    payoutDelayDays: 30,
    // Não aceita Pix: carrinho com o sebo só paga com cartão.
    acceptsPix: false,
    products: [
      {
        id: "prod-livro",
        name: "Livro usado: romance brasileiro",
        priceCents: 3_500,
        weightGrams: 500,
      },
      {
        id: "prod-marcador",
        name: "Kit de marcadores de página",
        priceCents: 1_990,
        weightGrams: 50,
      },
    ],
  },
];

/**
 * Tabela de frete simulada: três regiões por faixa de CEP de destino, três
 * faixas de peso e duas modalidades. Preço em centavos, prazo em dias úteis.
 */
const REGIONS = [
  {
    id: "sudeste",
    zipStart: "01000000",
    zipEnd: "39999999",
    base: 1_490,
    days: 4,
  },
  { id: "sul", zipStart: "80000000", zipEnd: "99999999", base: 1_890, days: 5 },
  {
    id: "demais",
    zipStart: "40000000",
    zipEnd: "79999999",
    base: 2_490,
    days: 8,
  },
];
const WEIGHTS = [
  { maxWeightGrams: 500, extra: 0 },
  { maxWeightGrams: 2_000, extra: 800 },
  { maxWeightGrams: 5_000, extra: 1_900 },
];
const SHIPPING_RATES = REGIONS.flatMap((region) =>
  WEIGHTS.flatMap((weight) => [
    {
      id: `${region.id}-economy-${weight.maxWeightGrams}`,
      service: "economy",
      zipStart: region.zipStart,
      zipEnd: region.zipEnd,
      maxWeightGrams: weight.maxWeightGrams,
      priceCents: region.base + weight.extra,
      deliveryDays: region.days,
    },
    {
      id: `${region.id}-express-${weight.maxWeightGrams}`,
      service: "express",
      zipStart: region.zipStart,
      zipEnd: region.zipEnd,
      maxWeightGrams: weight.maxWeightGrams,
      // Expresso: 80% mais caro e na metade do prazo (arredondado para cima).
      priceCents: Math.round(((region.base + weight.extra) * 18) / 10),
      deliveryDays: Math.ceil(region.days / 2),
    },
  ]),
);

/** Cupons de demonstração: um de cada tipo e de cada quem banca. */
const COUPONS = [
  {
    // Plataforma banca 10% (até R$ 30) a partir de R$ 100, uma vez por comprador.
    code: "BEMVINDO10",
    type: "percentage",
    percentageBps: 1_000,
    maxDiscountCents: 3_000,
    minItemsCents: 10_000,
    maxUsesPerBuyer: 1,
  },
  {
    // A loja Ateliê Aurora banca R$ 15 nos itens dela a partir de R$ 80.
    code: "AURORA15",
    type: "fixed",
    amountCents: 1_500,
    minItemsCents: 8_000,
    maxUses: 100,
    sellerId: "seller-aurora",
  },
  {
    // A Casa Ipê banca o frete do pacote dela a partir de R$ 100 nos itens dela.
    // (Frete grátis bancado pela plataforma fica limitado às comissões do
    // pedido; ver `priceCart`.)
    code: "FRETEIPE",
    type: "free_shipping",
    minItemsCents: 10_000,
    sellerId: "seller-ipe",
  },
];

export const DEMO_CATALOG_SIZE = {
  sellers: SELLERS.length,
  shippingRates: SHIPPING_RATES.length,
  coupons: COUPONS.length,
};

/**
 * Cria ou atualiza o catálogo. Não toca na contagem de usos dos cupons nem na
 * carteira do Asaas dos vendedores.
 */
export async function applyDemoCatalog(
  prisma: PrismaClient,
  platformRecipientId: string,
): Promise<void> {
  // Recebedor da plataforma: recebe as comissões e responde por taxas e chargeback.
  await prisma.fakeGatewayRecipient.upsert({
    where: { id: platformRecipientId },
    create: { id: platformRecipientId, name: "Plataforma" },
    update: {},
  });

  for (const { products, ...seller } of SELLERS) {
    // Recebedor no gateway falso, criado direto (o seed não passa pela API).
    const recipientId = `rp_fake_${seller.id}`;
    await prisma.fakeGatewayRecipient.upsert({
      where: { id: recipientId },
      create: { id: recipientId, name: seller.name },
      update: { name: seller.name },
    });
    const data = { ...seller, fakeRecipientId: recipientId };
    await prisma.seller.upsert({
      where: { id: seller.id },
      create: data,
      update: data,
    });

    for (const product of products) {
      const productData = { ...product, sellerId: seller.id };
      await prisma.product.upsert({
        where: { id: product.id },
        create: productData,
        update: productData,
      });
    }
  }
  for (const rate of SHIPPING_RATES) {
    await prisma.shippingRate.upsert({
      where: { id: rate.id },
      create: rate,
      update: rate,
    });
  }

  // A contagem de usos não é tocada: reaplicar o seed não devolve usos.
  for (const coupon of COUPONS) {
    await prisma.coupon.upsert({
      where: { code: coupon.code },
      create: coupon,
      update: coupon,
    });
  }
}
