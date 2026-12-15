import { defineConfig, devices } from "@playwright/test";
import { CRON_SECRET, JOBS_SECRET } from "./tests/e2e/secrets";

/**
 * E2E do checkout: sobe a API (gateway falso, banco próprio `_test`) e o
 * Next.js em portas próprias, para não brigar com o ambiente de trabalho.
 */
// Outra porta, se estas estiverem ocupadas: WEB_E2E_PORT e WEB_E2E_API_PORT.
const WEB_PORT = Number(process.env.WEB_E2E_PORT ?? 3100);
const API_PORT = Number(process.env.WEB_E2E_API_PORT ?? 3101);
const DATABASE_URL =
  process.env.WEB_E2E_DATABASE_URL ??
  "postgresql://checkout:checkout@localhost:5433/checkout_web_test";

export default defineConfig({
  testDir: "tests/e2e",
  // Os testes dividem o banco e o painel do vendedor: um por vez.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    {
      command:
        "node ../web/tests/e2e/prepare-db.mjs && npm run build && node dist/src/main.js",
      cwd: "../api",
      url: `http://localhost:${API_PORT}/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        NODE_ENV: "test",
        DATABASE_URL,
        PORT: String(API_PORT),
        PAYMENT_GATEWAY: "fake",
        FAKE_GATEWAY_WEBHOOK_SECRET: "segredo-do-e2e-do-checkout-32-caracteres",
        FAKE_GATEWAY_WEBHOOK_URL: "",
        JOBS_SECRET,
        DEMO_CLEANUP_ENABLED: "true",
        ACCEPTANCE_WINDOW_MINUTES: "60",
        WEB_ORIGINS: `http://localhost:${WEB_PORT}`,
      },
    },
    {
      command: `npx next dev -p ${WEB_PORT}`,
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        NEXT_DIST_DIR: ".next-e2e",
        NEXT_PUBLIC_API_URL: `http://localhost:${API_PORT}`,
        CRON_SECRET,
        JOBS_SECRET,
      },
    },
  ],
});
