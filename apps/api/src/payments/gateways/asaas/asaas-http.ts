import {
  GatewayTimeoutError,
  GatewayUnavailableError,
} from "../../gateway.errors";

/** URL da API v3 do sandbox. A demonstração nunca fala com a produção. */
export const ASAAS_SANDBOX_URL = "https://api-sandbox.asaas.com/v3";

export type FetchFn = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;

export interface AsaasErrorItem {
  code: string;
  description: string;
}

/**
 * Requisição recusada pelo Asaas (4xx), com os erros que ele devolveu. O
 * adaptador decide o que cada um significa para o domínio.
 */
export class AsaasRequestError extends Error {
  override readonly name = "AsaasRequestError";

  constructor(
    readonly status: number,
    readonly errors: AsaasErrorItem[],
  ) {
    super(
      errors.map((error) => error.description).join("; ") ||
        `Asaas respondeu ${status}`,
    );
  }

  /** Algum erro com a descrição que contém o trecho (o Asaas não tem códigos finos). */
  mentions(fragment: string): boolean {
    const needle = fragment.toLowerCase();
    return this.errors.some((error) =>
      error.description.toLowerCase().includes(needle),
    );
  }
}

export interface AsaasHttpOptions {
  apiKey: string;
  baseUrl?: string;
  /** Os testes de contrato passam um que reproduz respostas gravadas. */
  fetch?: FetchFn;
  timeoutMs?: number;
}

/**
 * Cliente HTTP mínimo da API v3. Não repete nada: quem repete é o domínio
 * (`withGatewayRetry`), e o adaptador consulta antes de repetir uma criação.
 */
export class AsaasHttp {
  private readonly baseUrl: string;
  private readonly fetchFn: FetchFn;
  private readonly timeoutMs: number;

  constructor(private readonly options: AsaasHttpOptions) {
    this.baseUrl = (options.baseUrl ?? ASAAS_SANDBOX_URL).replace(/\/$/, "");
    this.fetchFn = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  get<T>(path: string): Promise<T> {
    return this.request<T>("GET", path);
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>("POST", path, body);
  }

  async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        headers: {
          access_token: this.options.apiKey,
          "content-type": "application/json",
          "user-agent": "marketplace-checkout-demo",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      // Sem resposta: a operação pode ter acontecido no Asaas.
      throw new GatewayTimeoutError(
        `Asaas sem resposta: ${(error as Error).name}`,
      );
    }

    const text = await response.text();
    const json = text ? (JSON.parse(text) as unknown) : null;
    if (response.ok) return json as T;

    if (response.status === 429 || response.status >= 500) {
      throw new GatewayUnavailableError(
        `Asaas indisponível (${response.status})`,
      );
    }
    const errors = (json as { errors?: AsaasErrorItem[] } | null)?.errors ?? [];
    throw new AsaasRequestError(response.status, errors);
  }
}
