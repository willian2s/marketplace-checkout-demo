import { execSync } from "node:child_process";
import { Client } from "pg";
import { TEST_DATABASE_URL } from "./env";

/**
 * Cria o banco de teste se faltar e aplica as migrações pendentes e o seed
 * (os dois não apagam nada). Os testes limpam os próprios dados.
 */
export default async function setup(): Promise<void> {
  const url = new URL(TEST_DATABASE_URL);
  const database = url.pathname.slice(1);
  // Os testes apagam dados: nunca rodar fora de um banco de teste.
  if (!database.endsWith("_test")) {
    throw new Error(`Banco de teste deve terminar em _test: ${database}`);
  }
  const admin = new URL(TEST_DATABASE_URL);
  admin.pathname = "/postgres";

  const client = new Client({ connectionString: admin.toString() });
  await client.connect();
  const exists = await client.query(
    "SELECT 1 FROM pg_database WHERE datname = $1",
    [database],
  );
  if (exists.rowCount === 0)
    await client.query(`CREATE DATABASE "${database}"`);
  await client.end();

  const env = { ...process.env, DATABASE_URL: TEST_DATABASE_URL };
  execSync("npx prisma migrate deploy", { env, stdio: "pipe" });
  execSync("npx tsx prisma/seed.ts", { env, stdio: "pipe" });
}
