/**
 * Grava as respostas do sandbox do Asaas para o teste de contrato:
 * `npm run asaas:record -w @checkout-demo/api [cenário...]`. Precisa de
 * `ASAAS_API_KEY`, `ASAAS_DEMO_BUYER_CPF` e de um vendedor com subconta
 * (`npm run asaas:sellers`). Roda cada cenário de
 * `test/payments/asaas/scenarios.ts` pelo próprio adaptador e grava as
 * chamadas em `test/payments/asaas/fixtures/`, sem dados do titular, do
 * cartão nem chaves.
 */
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AsaasGateway } from "../src/payments/gateways/asaas/asaas-gateway";
import { AsaasHttp } from "../src/payments/gateways/asaas/asaas-http";
import { CardEncryption } from "../src/payments/gateways/asaas/card-encryption";
import { recordingFetch } from "../test/payments/asaas/asaas-recording";
import type {
  AsaasFixture,
  AsaasInteraction,
} from "../test/payments/asaas/asaas-recording";
import { SCENARIOS } from "../test/payments/asaas/scenarios";
import type { ScenarioName } from "../test/payments/asaas/scenarios";
import { asaasEnv, demoBuyer } from "./asaas-env";

const FIXTURES = join(__dirname, "../test/payments/asaas/fixtures");

async function main() {
  const env = asaasEnv();
  const http = new AsaasHttp(env);
  const accounts = await http.get<{ data: { walletId: string }[] | null }>(
    "/accounts?limit=1",
  );
  const sellerWallet = accounts.data?.[0]?.walletId;
  if (!sellerWallet) {
    throw new Error("Nenhuma subconta: rode `npm run asaas:sellers` antes");
  }
  mkdirSync(FIXTURES, { recursive: true });

  const only = process.argv.slice(2) as ScenarioName[];
  const names = (Object.keys(SCENARIOS) as ScenarioName[]).filter(
    (name) => only.length === 0 || only.includes(name),
  );
  for (const scenario of names) {
    const run = randomUUID().slice(0, 8);
    const keys: Record<string, string> = {};
    const interactions: AsaasInteraction[] = [];
    const recordedAt = new Date();
    const cards = new CardEncryption();
    const gateway = new AsaasGateway({
      ...env,
      webhookToken: "nao-usado-na-gravacao-nao-usado-na-gravacao",
      cards,
      buyer: demoBuyer(env.buyerCpf),
      fetch: recordingFetch(interactions),
      now: () => recordedAt,
    });
    const ids = { sellerWallet };
    await SCENARIOS[scenario]({
      gateway,
      cards,
      ids,
      key: (step) => (keys[step] ??= `contract:${scenario}:${step}:${run}`),
      pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    });
    const fixture: AsaasFixture = {
      scenario,
      recordedAt: recordedAt.toISOString(),
      keys,
      ids,
      interactions,
    };
    writeFileSync(
      join(FIXTURES, `${scenario}.json`),
      `${JSON.stringify(fixture, null, 2)}\n`,
    );
    console.log(`${scenario}: ${interactions.length} chamadas gravadas`);
  }
}

main().catch((error: unknown) => {
  const err = error as Error;
  console.error(`${err.name}: ${err.message}`);
  process.exit(1);
});
