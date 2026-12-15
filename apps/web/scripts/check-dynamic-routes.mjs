/**
 * Depois do build: rotas que precisam rodar a cada requisição não podem ter
 * sido pré-renderizadas. Com Cache Components, uma rota GET que não lê a
 * requisição vira estática, e o cron da Vercel receberia a resposta do build.
 */
import { readFileSync } from "node:fs";

const MUST_BE_DYNAMIC = ["/api/cron/cleanup"];

const manifest = JSON.parse(
  readFileSync(new URL("../.next/prerender-manifest.json", import.meta.url)),
);
const prerendered = MUST_BE_DYNAMIC.filter((route) => route in manifest.routes);
if (prerendered.length > 0) {
  console.error(`Rotas que deviam ser dinâmicas: ${prerendered.join(", ")}`);
  process.exit(1);
}
console.log(`Rotas dinâmicas conferidas: ${MUST_BE_DYNAMIC.join(", ")}`);
