import { z } from "zod";
import { GATEWAY_NAMES } from "../payments/gateway.port";

/**
 * Variáveis de ambiente validadas na subida: se faltar alguma, a API não
 * sobe e a mensagem diz qual. Lista completa em `.env.example`.
 */
const envSchema = z.object({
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
  /** Recebedor da plataforma no gateway falso (criado pelo seed). */
  FAKE_PLATFORM_RECIPIENT_ID: z.string().min(1).default("rp_fake_platform"),
  /**
   * Prazo para o vendedor responder, em minutos. Precisa ser menor que o
   * prazo de captura do gateway; na demonstração, curto para dar para ver.
   */
  ACCEPTANCE_WINDOW_MINUTES: z.coerce.number().int().positive().default(2_880),
  PIX_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(1_800),
  /** Validade da cotação de frete mostrada ao comprador. */
  SHIPPING_QUOTE_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  /** Protege o endpoint das tarefas periódicas (chamado por agendamento externo). */
  JOBS_SECRET: z.string().min(32),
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
