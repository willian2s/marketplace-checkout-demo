import { HttpStatus, Inject, Injectable, NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { ENV } from "../config/config.module";
import type { Env } from "../config/env";

/** Requisições por IP a cada minuto, por grupo de rotas. */
export const RATE_LIMITS = {
  /** Criar pedido: o que mais pesa (cobrança, cotação, escrita em lote). */
  orders: 10,
  /** Demais escritas: cotação do carrinho, painel do vendedor, Pix simulado. */
  write: 60,
  /** Leituras: vitrine, pedido, painel. */
  read: 300,
} as const;

export type RateLimitGroup = keyof typeof RATE_LIMITS;

const WINDOW_MS = 60_000;

/**
 * Fora do limite: o health check do Render (e a tela que espera a API
 * acordar), os webhooks (o gateway falso entrega pela própria API) e as
 * tarefas internas, protegidas por segredo.
 */
const EXEMPT = [/^\/health$/, /^\/webhooks\//, /^\/internal\/jobs\//];

export function rateLimitGroup(
  method: string,
  path: string,
): RateLimitGroup | null {
  if (method === "OPTIONS" || EXEMPT.some((pattern) => pattern.test(path))) {
    return null;
  }
  if (method === "GET" || method === "HEAD") return "read";
  if (method === "POST" && path === "/orders") return "orders";
  return "write";
}

/**
 * Contador de janela fixa em memória. Basta para a demonstração, que roda
 * numa instância só; com mais de uma, o contador iria para um armazenamento
 * compartilhado (Redis, por exemplo).
 */
export class FixedWindowCounter {
  private readonly windows = new Map<
    string,
    { count: number; resetAt: number }
  >();

  constructor(private readonly now: () => number = Date.now) {}

  /** Conta a requisição; devolve os segundos de espera se passou do limite. */
  hit(key: string, limit: number): { allowed: boolean; retryAfter: number } {
    const now = this.now();
    let window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      if (this.windows.size > 10_000) this.sweep(now);
      window = { count: 0, resetAt: now + WINDOW_MS };
      this.windows.set(key, window);
    }
    window.count += 1;
    return {
      allowed: window.count <= limit,
      retryAfter: Math.ceil((window.resetAt - now) / 1000),
    };
  }

  private sweep(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }
}

/**
 * Limite de requisições por IP da demonstração pública
 * (`RATE_LIMIT_ENABLED`). O IP vem de `req.ip`, que respeita o
 * `TRUST_PROXY_HOPS` configurado em `main.ts`.
 */
@Injectable()
export class RateLimitMiddleware implements NestMiddleware {
  private readonly counter = new FixedWindowCounter();

  constructor(@Inject(ENV) private readonly env: Env) {}

  use(req: Request, res: Response, next: NextFunction): void {
    if (!this.env.RATE_LIMIT_ENABLED) return next();
    // `req.path` é relativo à montagem do middleware; o caminho completo
    // vem de `originalUrl`, sem a query string.
    const path = req.originalUrl.split("?", 1)[0] ?? "/";
    const group = rateLimitGroup(req.method, path);
    if (!group) return next();

    const { allowed, retryAfter } = this.counter.hit(
      `${group}:${req.ip ?? "desconhecido"}`,
      RATE_LIMITS[group],
    );
    if (allowed) return next();
    res.setHeader("Retry-After", String(retryAfter));
    res.status(HttpStatus.TOO_MANY_REQUESTS).json({
      statusCode: HttpStatus.TOO_MANY_REQUESTS,
      code: "rate_limited",
      message: `Muitas requisições em pouco tempo. Tente de novo em ${retryAfter} s.`,
    });
  }
}
