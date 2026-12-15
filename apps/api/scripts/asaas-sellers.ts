/**
 * Prepara os vendedores do seed no sandbox do Asaas:
 * `npm run asaas:sellers -w @checkout-demo/api`.
 *
 * Cria a subconta de cada vendedor que ainda não tem carteira e grava a
 * carteira em `sellers.asaas_wallet_id`. Rodar de novo não duplica: antes de
 * criar, procura uma subconta com o mesmo CPF. No sandbox, a subconta com
 * dados válidos é aprovada na hora (limite de 20 por dia).
 *
 * Precisa no `apps/api/.env`: `ASAAS_API_KEY`, `DATABASE_URL`,
 * `ASAAS_SELLER_CPFS` (um CPF de teste por vendedor, separados por vírgula,
 * na ordem do id) e `ASAAS_SELLER_EMAIL` (com `{seller}`, ex.:
 * `vendedor+{seller}@example.com`). Endereço e renda são fictícios. A chave
 * da API de cada subconta, que o Asaas devolve na criação, não é gravada nem
 * mostrada.
 */
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { AsaasGateway } from "../src/payments/gateways/asaas/asaas-gateway";
import { AsaasHttp } from "../src/payments/gateways/asaas/asaas-http";
import { CardEncryption } from "../src/payments/gateways/asaas/card-encryption";
import { asaasEnv, demoBuyer } from "./asaas-env";

async function main() {
  const env = asaasEnv();
  const cpfs = (process.env.ASAAS_SELLER_CPFS ?? "")
    .split(",")
    .map((cpf) => cpf.trim())
    .filter(Boolean);
  const emailTemplate = process.env.ASAAS_SELLER_EMAIL ?? "";
  if (!emailTemplate.includes("{seller}")) {
    throw new Error("Defina ASAAS_SELLER_EMAIL com {seller}");
  }
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
  });
  const http = new AsaasHttp(env);
  const gateway = new AsaasGateway({
    ...env,
    webhookToken: "nao-usado-neste-script-nao-usado-neste-script",
    cards: new CardEncryption(),
    buyer: demoBuyer(env.buyerCpf),
  });

  try {
    const sellers = await prisma.seller.findMany({ orderBy: { id: "asc" } });
    if (cpfs.length < sellers.length) {
      throw new Error(
        `ASAAS_SELLER_CPFS tem ${cpfs.length} CPFs para ${sellers.length} vendedores`,
      );
    }
    for (const [index, seller] of sellers.entries()) {
      if (seller.asaasWalletId) {
        console.log(`${seller.name}: carteira já gravada`);
        continue;
      }
      const cpf = cpfs[index]!;
      const existing = await http.get<{
        data: { walletId: string }[] | null;
      }>(`/accounts?cpfCnpj=${cpf}`);
      let walletId = existing.data?.[0]?.walletId;
      if (!walletId) {
        const slug = seller.id.replace(/^seller-/, "");
        ({ walletId } = await gateway.createSubaccount({
          name: seller.name,
          email: emailTemplate.replace("{seller}", slug),
          cpf,
          birthDate: "1990-05-10",
          mobilePhone: "11988887777",
          incomeValue: 5_000,
          address: "Avenida Paulista",
          addressNumber: "1000",
          province: "Bela Vista",
          postalCode: "01310100",
        }));
      }
      await prisma.seller.update({
        where: { id: seller.id },
        data: { asaasWalletId: walletId },
      });
      console.log(`${seller.name}: carteira ${walletId}`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  const err = error as Error;
  console.error(`${err.name}: ${err.message}`);
  process.exit(1);
});
