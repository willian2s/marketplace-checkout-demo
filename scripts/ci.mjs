#!/usr/bin/env node
/**
 * CI local: as mesmas verificações de um pipeline, rodadas na máquina.
 *
 *   npm run ci        lint, tipos, formatação, testes, build e gitleaks
 *   npm run ci:full   tudo isso, a imagem da API (como no Render, sem .env)
 *                     e os E2E da API e do checkout (sobe o PostgreSQL do
 *                     docker compose)
 *
 * Para na primeira etapa que falhar e mostra o tempo de cada uma. Não precisa
 * de nenhuma credencial: tudo roda no gateway falso.
 */
import { spawnSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GITLEAKS_IMAGE = "ghcr.io/gitleaks/gitleaks:v8.30.1";
const full = process.argv.includes("--full");

function has(command) {
  return spawnSync(command, ["version"], { stdio: "ignore" }).status === 0;
}

/** gitleaks local se houver; senão, a imagem oficial com versão fixa. */
function gitleaks() {
  const args = ["--redact", "--no-banner"];
  if (has("gitleaks")) {
    return [
      "gitleaks",
      "git",
      ".",
      ...args,
      "--gitleaks-ignore-path",
      ".gitleaksignore",
    ];
  }
  return [
    "docker",
    "run",
    "--rm",
    "-v",
    `${ROOT}:/repo:ro`,
    GITLEAKS_IMAGE,
    "git",
    "/repo",
    ...args,
    "--gitleaks-ignore-path",
    "/repo/.gitleaksignore",
  ];
}

const steps = [
  ["Lint", ["npm", "run", "lint"]],
  ["Tipos", ["npm", "run", "typecheck"]],
  ["Formatação", ["npm", "run", "format:check"]],
  ["Testes", ["npm", "test"]],
  ["Build", ["npm", "run", "build"]],
  ["Segredos no histórico (gitleaks)", gitleaks()],
];
if (full) {
  steps.push(
    // --env-file /dev/null: o compose não lê o .env da raiz, que pode ter a
    // chave do Asaas (o $ dela vira interpolação e aparece nos avisos).
    [
      "PostgreSQL (docker compose)",
      [
        "docker",
        "compose",
        "--env-file",
        "/dev/null",
        "up",
        "-d",
        "--wait",
        "db",
      ],
    ],
    // O Render monta a imagem a partir do Git, sem nenhum .env: o
    // .dockerignore garante o mesmo aqui.
    [
      "Imagem da API (docker build)",
      [
        "docker",
        "build",
        "--quiet",
        "--file",
        "apps/api/Dockerfile",
        "--tag",
        "checkout-demo-api:ci",
        ".",
      ],
    ],
    ["E2E da API", ["npm", "run", "test:e2e", "-w", "@checkout-demo/api"]],
    ["E2E do checkout", ["npm", "run", "test:e2e", "-w", "@checkout-demo/web"]],
  );
}

const results = [];
for (const [name, [command, ...args]] of steps) {
  console.log(`\n▶ ${name}`);
  const started = Date.now();
  const { status } = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  results.push(`${status === 0 ? "✔" : "✖"} ${name} (${seconds} s)`);
  if (status !== 0) {
    console.log(`\n${results.join("\n")}\n\nCI falhou em: ${name}`);
    process.exit(status ?? 1);
  }
}
console.log(`\n${results.join("\n")}\n\nCI ${full ? "completo " : ""}passou.`);
