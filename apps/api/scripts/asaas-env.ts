/** Leitura comum do `.env` dos scripts do Asaas (sandbox). */
import "dotenv/config";
import { ASAAS_SANDBOX_URL } from "../src/payments/gateways/asaas/asaas-http";

export function asaasEnv() {
  const apiKey = process.env.ASAAS_API_KEY;
  if (!apiKey?.startsWith("$aact_hmlg_")) {
    throw new Error(
      "Defina ASAAS_API_KEY com uma chave do sandbox ($aact_hmlg_)",
    );
  }
  const buyerCpf = process.env.ASAAS_DEMO_BUYER_CPF ?? "";
  if (!/^\d{11}$/.test(buyerCpf)) {
    throw new Error("Defina ASAAS_DEMO_BUYER_CPF (11 dígitos)");
  }
  return {
    apiKey,
    baseUrl: process.env.ASAAS_API_URL || ASAAS_SANDBOX_URL,
    buyerCpf,
    webhookToken: process.env.ASAAS_WEBHOOK_TOKEN ?? "",
  };
}

/** Mesmo comprador de teste da API (`payments.module.ts`). */
export function demoBuyer(cpf: string) {
  return {
    name: "Comprador da Demonstração",
    email: "comprador@example.com",
    cpf,
    postalCode: "01310100",
    addressNumber: "100",
    phone: "11999999999",
  };
}
