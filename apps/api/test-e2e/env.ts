/** Ambiente dos testes E2E, definido antes de a API ler a configuração. */
export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  "postgresql://checkout:checkout@localhost:5433/checkout_test";

Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: TEST_DATABASE_URL,
  PAYMENT_GATEWAY: "fake",
  FAKE_GATEWAY_CAPTURE: "deferred",
  // Sem Asaas nos E2E, mesmo com a chave no .env local: tudo no gateway falso.
  ASAAS_API_KEY: "",
  ASAAS_WEBHOOK_TOKEN: "",
  ASAAS_DEMO_BUYER_CPF: "",
  FAKE_GATEWAY_WEBHOOK_SECRET: "segredo-dos-testes-e2e-com-32-caracteres",
  // Porta fechada até a app subir (`createApp` troca pela porta real): as
  // tarefas da subida não entregam webhooks para outra API local.
  FAKE_GATEWAY_WEBHOOK_URL: "http://127.0.0.1:9/webhooks/fake",
  FAKE_PLATFORM_RECIPIENT_ID: "rp_fake_platform",
  JOBS_SECRET: "segredo-de-tarefas-dos-testes-e2e-32ch",
  ACCEPTANCE_WINDOW_MINUTES: "60",
  PIX_EXPIRES_IN_SECONDS: "900",
});
