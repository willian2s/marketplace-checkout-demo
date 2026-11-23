// Prepara o banco do E2E do checkout antes de a API subir: cria se faltar,
// aplica as migrações e o seed e limpa pedidos de execuções anteriores.
// Roda com o diretório de trabalho em apps/api (Prisma e seed ficam lá).
import { execSync } from "node:child_process";
import pg from "pg";

const url = new URL(process.env.DATABASE_URL);
const database = url.pathname.slice(1);
// Este script apaga dados: nunca rodar fora de um banco de teste.
if (!database.endsWith("_test")) {
  throw new Error(`Banco de teste deve terminar em _test: ${database}`);
}

const admin = new URL(url);
admin.pathname = "/postgres";
const adminClient = new pg.Client({ connectionString: admin.toString() });
await adminClient.connect();
const exists = await adminClient.query(
  "SELECT 1 FROM pg_database WHERE datname = $1",
  [database],
);
if (exists.rowCount === 0) {
  await adminClient.query(`CREATE DATABASE "${database}"`);
}
await adminClient.end();

execSync("npx prisma migrate deploy", { stdio: "pipe" });
execSync("npx tsx prisma/seed.ts", { stdio: "pipe" });

const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
await client.query(
  `TRUNCATE payouts, early_transfer_outcomes, coupon_redemptions, refund_allocations, refunds,
    order_events, order_items, sub_orders, orders, idempotency_keys, webhook_events,
    shipping_quotes, fake_gateway_charges, fake_gateway_transfers,
    fake_gateway_idempotency_keys, fake_gateway_events`,
);
await client.end();
