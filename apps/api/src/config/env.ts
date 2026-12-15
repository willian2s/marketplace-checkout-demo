import { z } from "zod";
import { GATEWAY_NAMES } from "../payments/gateway.port";
import { ASAAS_SANDBOX_URL } from "../payments/gateways/asaas/asaas-http";

/** Variável vazia no `.env` conta como ausente. */
function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess(
    (value) => (value === "" ? undefined : value),
    schema.optional(),
  );
}

/** O Asaas só entra com as três (`payments.module.ts`). */
export const ASAAS_REQUIRED = [
  "ASAAS_API_KEY",
  "ASAAS_WEBHOOK_TOKEN",
  "ASAAS_DEMO_BUYER_CPF",
] as const;

/**
 * Variáveis de ambiente validadas na subida: se faltar alguma, a API não
 * sobe e a mensagem diz qual. Lista completa em `.env.example`.
 */
const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    PORT: z.coerce.number().int().positive().default(3001),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    /** Gateway dos pedidos novos. Pedidos antigos seguem no gateway de origem. */
    PAYMENT_GATEWAY: z.enum(GATEWAY_NAMES).default("fake"),
    FAKE_GATEWAY_WEBHOOK_SECRET: z.string().min(32),
    /**
     * Para onde o gateway falso entrega os webhooks. Sem valor, a própria API
     * (`http://127.0.0.1:<PORT>/webhooks/fake`).
     */
    FAKE_GATEWAY_WEBHOOK_URL: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.url({ protocol: /^https?$/ }).optional(),
    ),
    /**
     * Modo do gateway falso: `deferred` (reserva e captura depois) ou
     * `immediate` (cobra na hora, com split nativo, como o Asaas).
     */
    FAKE_GATEWAY_CAPTURE: z.enum(["deferred", "immediate"]).default("deferred"),
    /** Asaas (027-07). Só chave do sandbox: a demonstração nunca cobra de verdade. */
    ASAAS_API_KEY: optional(
      z.string().startsWith("$aact_hmlg_", "use uma chave do sandbox"),
    ),
    ASAAS_API_URL: z.url({ protocol: /^https$/ }).default(ASAAS_SANDBOX_URL),
    /** Token que o Asaas manda no cabeçalho `asaas-access-token` dos webhooks. */
    ASAAS_WEBHOOK_TOKEN: optional(z.string().min(32)),
    /** CPF do comprador de teste do sandbox (o titular do cartão das cobranças). */
    ASAAS_DEMO_BUYER_CPF: optional(z.string().regex(/^\d{11}$/, "11 dígitos")),
    /** Recebedor da plataforma no gateway falso (criado pelo seed). */
    FAKE_PLATFORM_RECIPIENT_ID: z.string().min(1).default("rp_fake_platform"),
    /**
     * Prazo para o vendedor responder, em minutos. Precisa ser menor que o
     * prazo de captura do gateway; na demonstração, curto para dar para ver.
     */
    ACCEPTANCE_WINDOW_MINUTES: z.coerce
      .number()
      .int()
      .positive()
      .default(2_880),
    PIX_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(1_800),
    /** Validade da cotação de frete mostrada ao comprador. */
    SHIPPING_QUOTE_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    /** Protege o endpoint das tarefas periódicas (chamado por agendamento externo). */
    JOBS_SECRET: z.string().min(32),
    /**
     * Libera `POST /internal/jobs/cleanup`, que apaga todos os pedidos da
     * demonstração pública. Desligado por padrão; só vale com o gateway falso.
     */
    /**
     * Limite de requisições por IP (`src/common/rate-limit.ts`). Ligado na
     * demonstração pública; desligado por padrão para os testes.
     */
    RATE_LIMIT_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    /**
     * Quantos proxies confiáveis ficam na frente da API (`trust proxy` do
     * Express): com N, o IP do cliente é o N-ésimo do X-Forwarded-For a
     * partir do fim. 0 ignora o cabeçalho (acesso direto); no Render são 3
     * (ver render.yaml).
     */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
    DEMO_CLEANUP_ENABLED: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
    /**
     * Origens do checkout no navegador que podem chamar a API (CORS), separadas
     * por vírgula. Sem valor, nenhuma.
     */
    WEB_ORIGINS: z
      .string()
      .optional()
      .transform((value) =>
        (value ?? "")
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url({ protocol: /^https?$/ }))),
  })
  .superRefine((env, ctx) => {
    // Com o Asaas nos pedidos novos, as variáveis dele são obrigatórias.
    if (env.PAYMENT_GATEWAY !== "asaas") return;
    for (const key of ASAAS_REQUIRED) {
      if (!env[key]) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: "obrigatória com PAYMENT_GATEWAY=asaas",
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined>): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `- ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Configuração inválida:\n${problems}`);
  }
  return result.data;
}
