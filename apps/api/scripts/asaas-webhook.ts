/**
 * Aponta o webhook do sandbox do Asaas para a API:
 * `npm run asaas:webhook -w @checkout-demo/api -- https://<túnel>/webhooks/asaas`.
 *
 * Na máquina local, a API precisa de uma URL pública (ex.: `cloudflared
 * tunnel --url http://localhost:3001` ou `ngrok http 3001`). Cria o webhook da demonstração ou
 * atualiza a URL do existente, sempre com o token `ASAAS_WEBHOOK_TOKEN`, que
 * o Asaas manda no cabeçalho `asaas-access-token` e a API confere. Falhas de
 * entrega vão para `ASAAS_WEBHOOK_EMAIL` (o Asaas exige um e-mail); sem ele,
 * o alias de `ASAAS_SELLER_EMAIL` com `{seller}` = `webhook`.
 */
import { AsaasHttp } from "../src/payments/gateways/asaas/asaas-http";
import { asaasEnv } from "./asaas-env";

const NAME = "marketplace-checkout-demo";

/** Eventos que o adaptador traduz (`toGatewayEvent`). */
const EVENTS = [
  "PAYMENT_CONFIRMED",
  "PAYMENT_RECEIVED",
  "PAYMENT_OVERDUE",
  "PAYMENT_DELETED",
  "PAYMENT_REFUNDED",
  "PAYMENT_PARTIALLY_REFUNDED",
  "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED",
  "PAYMENT_REPROVED_BY_RISK_ANALYSIS",
];

async function main() {
  const env = asaasEnv();
  const url = process.argv[2];
  if (!url?.startsWith("https://")) {
    throw new Error("Informe a URL pública HTTPS do webhook");
  }
  if (env.webhookToken.length < 32) {
    throw new Error("Defina ASAAS_WEBHOOK_TOKEN (mínimo 32 caracteres)");
  }
  const email =
    process.env.ASAAS_WEBHOOK_EMAIL ??
    process.env.ASAAS_SELLER_EMAIL?.replace("{seller}", "webhook");
  if (!email) {
    throw new Error("Defina ASAAS_WEBHOOK_EMAIL (avisos de falha de entrega)");
  }
  const http = new AsaasHttp(env);
  const body = {
    name: NAME,
    url,
    email,
    enabled: true,
    interrupted: false,
    apiVersion: 3,
    authToken: env.webhookToken,
    sendType: "SEQUENTIALLY",
    events: EVENTS,
  };
  const list = await http.get<{
    data: { id: string; name: string }[] | null;
  }>("/webhooks");
  const existing = list.data?.find((webhook) => webhook.name === NAME);
  if (existing) {
    await http.request("PUT", `/webhooks/${existing.id}`, body);
    console.log(`Webhook atualizado: ${url}`);
  } else {
    await http.post("/webhooks", body);
    console.log(`Webhook criado: ${url}`);
  }
}

main().catch((error: unknown) => {
  const err = error as Error;
  console.error(`${err.name}: ${err.message}`);
  process.exit(1);
});
