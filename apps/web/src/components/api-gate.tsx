"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { Button } from "./ui";

const RETRY_MS = 3_000;
/**
 * O Render não recusa a requisição enquanto acorda a API: segura a conexão
 * até ela subir. Resposta mais lenta que isto já é a API acordando.
 */
const SLOW_MS = 3_000;
/** O Render gratuito leva cerca de 1 minuto para acordar a API. */
const GIVE_UP_AFTER_MS = 120_000;

type GateState = "checking" | "waking" | "ready" | "down";

/**
 * Mostra "Acordando a demonstração" enquanto a API não responde, ou demora a
 * responder, em vez de um erro: a API hiberna depois de um tempo parada
 * (spec 027, seção 10).
 */
export function ApiGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const startedAt = Date.now();
    const slow = setTimeout(() => {
      if (!cancelled) {
        setState((current) => (current === "checking" ? "waking" : current));
      }
    }, SLOW_MS);

    async function check(): Promise<void> {
      try {
        await api.health();
        clearTimeout(slow);
        if (!cancelled) setState("ready");
      } catch {
        if (cancelled) return;
        if (Date.now() - startedAt > GIVE_UP_AFTER_MS) {
          clearTimeout(slow);
          setState("down");
          return;
        }
        setState("waking");
        timer = setTimeout(check, RETRY_MS);
      }
    }
    void check();
    return () => {
      cancelled = true;
      clearTimeout(slow);
      if (timer) clearTimeout(timer);
    };
  }, [attempt]);

  if (state === "ready") return <>{children}</>;

  return (
    <div
      className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-16 text-center"
      role="status"
      aria-live="polite"
    >
      {state === "down" ? (
        <>
          <h1 className="text-xl font-semibold">
            A demonstração não respondeu
          </h1>
          <p className="text-(--text-muted)">
            A API não acordou a tempo. Tente de novo em instantes.
          </p>
          <Button
            onClick={() => {
              setState("checking");
              setAttempt((value) => value + 1);
            }}
          >
            Tentar de novo
          </Button>
        </>
      ) : (
        <>
          <span
            aria-hidden="true"
            className="size-8 animate-spin rounded-full border-4 border-(--border) border-t-(--accent)"
          />
          <h1 className="text-xl font-semibold">
            {state === "waking" ? "Acordando a demonstração" : "Carregando"}
          </h1>
          {state === "waking" ? (
            <p className="text-(--text-muted)">
              A API fica desligada quando ninguém usa e leva cerca de um minuto
              para voltar. A página continua sozinha.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
