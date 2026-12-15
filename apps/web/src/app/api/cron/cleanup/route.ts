import { timingSafeEqual } from "node:crypto";
import { connection } from "next/server";
import { API_URL } from "@/lib/config";

/**
 * Limpeza diária da demonstração pública, disparada pelo cron da Vercel
 * (`vercel.json`). A Vercel chama com `Authorization: Bearer <CRON_SECRET>`;
 * esta rota acorda a API (o Render gratuito hiberna) e chama
 * `POST /internal/jobs/cleanup` com o `JOBS_SECRET`, que nunca vai ao
 * navegador.
 */

// O Render leva cerca de 1 minuto para acordar; a Vercel Hobby dá até 300 s.
export const maxDuration = 300;

const WAKE_TIMEOUT_MS = 240_000;
const RETRY_MS = 5_000;

function sameSecret(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function waitForApi(): Promise<boolean> {
  const deadline = Date.now() + WAKE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${API_URL}/health`, { cache: "no-store" });
      if (response.ok) return true;
    } catch {
      // Ainda acordando.
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
  }
  return false;
}

export async function GET(request: Request): Promise<Response> {
  // Sempre na hora da requisição: sem isto, o build guardaria a resposta
  // (com Cache Components, uma rota GET sem dados da requisição é estática).
  await connection();
  const cronSecret = process.env.CRON_SECRET;
  const jobsSecret = process.env.JOBS_SECRET;
  if (!cronSecret || !jobsSecret) {
    return Response.json({ error: "not_configured" }, { status: 404 });
  }
  const authorization = request.headers.get("authorization") ?? "";
  if (!sameSecret(authorization, `Bearer ${cronSecret}`)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  if (!(await waitForApi())) {
    console.error("Limpeza da demonstração: a API não acordou a tempo");
    return Response.json({ error: "api_unavailable" }, { status: 502 });
  }
  const response = await fetch(`${API_URL}/internal/jobs/cleanup`, {
    method: "POST",
    headers: { "x-jobs-secret": jobsSecret },
    cache: "no-store",
  });
  if (!response.ok) {
    console.error(
      `Limpeza da demonstração: a API respondeu ${response.status}`,
    );
    return Response.json({ error: "cleanup_failed" }, { status: 502 });
  }
  return Response.json(await response.json());
}
