import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import {
  applyDemoCatalog,
  DEMO_CATALOG_SIZE,
} from "../src/modules/demo/demo-catalog";

/** Seed: aplica o catálogo de demonstração (`src/modules/demo/demo-catalog.ts`). */
async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL não definida");
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
  try {
    await applyDemoCatalog(
      prisma,
      process.env.FAKE_PLATFORM_RECIPIENT_ID ?? "rp_fake_platform",
    );
    console.log(
      `Seed aplicado: ${DEMO_CATALOG_SIZE.sellers} vendedores, ${DEMO_CATALOG_SIZE.shippingRates} faixas de frete e ${DEMO_CATALOG_SIZE.coupons} cupons.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

void main();
