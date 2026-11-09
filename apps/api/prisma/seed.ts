import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

/**
 * Catálogo de demonstração: vendedores e produtos fictícios. Roda de novo sem
 * duplicar (upsert), e a limpeza diária da demonstração (027-08) o reaplica.
 */
const SELLERS = [
  {
    id: "seller-aurora",
    name: "Ateliê Aurora",
    originZipCode: "01310100",
    commissionBps: 1_200,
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

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL não definida");
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });

  try {
    // Recebedor da plataforma: recebe as comissões e responde por taxas e chargeback.
    const platformRecipientId =
      process.env.FAKE_PLATFORM_RECIPIENT_ID ?? "rp_fake_platform";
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
    console.log(`Seed aplicado: ${SELLERS.length} vendedores.`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
