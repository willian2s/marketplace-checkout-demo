"use client";

import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { REPOSITORY_URL } from "@/lib/config";
import { Button, buttonClass, displayClass } from "./ui";

const RETRY_MS = 3_000;
/**
 * O Render não recusa a requisição enquanto acorda a API: segura a conexão
 * até ela subir. Resposta mais lenta que isto já é a API acordando.
 */
const SLOW_MS = 3_000;
/** O Render gratuito leva cerca de 1 minuto para acordar a API. */
const EXPECTED_WAKE_MS = 60_000;
const GIVE_UP_AFTER_MS = 120_000;

type GateState = "checking" | "waking" | "ready" | "down";

const WHILE_YOU_WAIT = [
  {
    title: "Várias lojas, um pagamento só",
    text: "Cada vendedor tem o próprio frete, e o valor é dividido entre a plataforma e os vendedores (split).",
  },
  {
    title: "Cobrança só depois do aceite",
    text: "No cartão, o valor fica reservado até cada vendedor responder; a recusa devolve a parte daquela loja.",
  },
  {
    title: "Você faz os dois papéis",
    text: "Compre na loja e responda ao pedido no painel do vendedor, aceitando ou recusando.",
  },
];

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
    const started = Date.now();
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
        if (Date.now() - started > GIVE_UP_AFTER_MS) {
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

  if (state === "checking") {
    // A API acordada responde antes disto: nada pisca na tela.
    return (
      <div className="min-h-[60vh]" role="status">
        <span className="sr-only">Carregando</span>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10 sm:py-16">
      <div className="rounded-xl border border-(--border) bg-(--surface) p-6 sm:p-8">
        {state === "waking" ? (
          <Waking />
        ) : (
          <div role="alert" className="flex flex-col gap-3">
            <p className="text-sm font-medium text-(--danger)">
              Sem resposta depois de 2 minutos
            </p>
            <h1 className={`${displayClass} text-3xl font-semibold`}>
              A demonstração não respondeu
            </h1>
            <p className="text-(--text-muted)">
              O servidor gratuito da API não acordou a tempo. Costuma ser
              passageiro: tente de novo em instantes.
            </p>
            <div className="mt-2 flex flex-wrap gap-3">
              <Button
                onClick={() => {
                  setState("checking");
                  setAttempt((value) => value + 1);
                }}
              >
                Tentar de novo
              </Button>
              <a href={REPOSITORY_URL} className={buttonClass("secondary")}>
                Ver o código no GitHub
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** A tela aparece depois de SLOW_MS de espera: o contador parte dali. */
function Waking() {
  const [elapsed, setElapsed] = useState(SLOW_MS);

  useEffect(() => {
    const shownAt = Date.now() - SLOW_MS;
    const interval = setInterval(() => setElapsed(Date.now() - shownAt), 1_000);
    return () => clearInterval(interval);
  }, []);

  // Estimativa: chega a 90% em 1 minuto e sobe devagar depois disso.
  const ratio = elapsed / EXPECTED_WAKE_MS;
  const progress =
    ratio <= 1 ? ratio * 90 : 90 + 8 * (1 - Math.exp(-(ratio - 1)));
  const seconds = Math.floor(elapsed / 1000);

  return (
    <div className="flex flex-col gap-6">
      <div role="status" className="flex flex-col gap-3">
        <p className="flex items-center gap-2 text-sm font-medium text-(--accent)">
          <span aria-hidden="true" className="relative flex size-2.5">
            <span className="absolute inline-flex size-full rounded-full bg-(--accent) opacity-60 motion-safe:animate-ping" />
            <span className="relative inline-flex size-2.5 rounded-full bg-(--accent)" />
          </span>
          Ligando o servidor
        </p>
        <h1 className={`${displayClass} text-3xl font-semibold`}>
          Acordando a demonstração
        </h1>
        <p className="text-(--text-muted)">
          A API roda num servidor gratuito que desliga quando ninguém usa. Ela
          volta em cerca de um minuto, e a página continua sozinha.
        </p>
      </div>

      <div className="flex flex-col gap-2" aria-hidden="true">
        <div className="h-2 overflow-hidden rounded-full bg-(--surface-muted)">
          <div
            className="h-full rounded-full bg-(--accent) motion-safe:transition-[width] motion-safe:duration-1000 motion-safe:ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>
        <p className="flex justify-between text-xs text-(--text-muted) tabular-nums">
          <span>{seconds} s</span>
          <span>cerca de 1 min</span>
        </p>
      </div>

      <div className="flex flex-col gap-3 border-t border-(--border) pt-6">
        <h2 className="text-sm font-semibold">Enquanto isso</h2>
        <ol className="flex flex-col gap-4">
          {WHILE_YOU_WAIT.map((item, index) => (
            <li key={item.title} className="flex gap-3">
              <span
                aria-hidden="true"
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-(--surface-muted) text-sm font-semibold text-(--accent)"
              >
                {index + 1}
              </span>
              <div className="flex flex-col gap-0.5">
                <p className="font-medium">{item.title}</p>
                <p className="text-sm text-(--text-muted)">{item.text}</p>
              </div>
            </li>
          ))}
        </ol>
        <a
          href={REPOSITORY_URL}
          className="mt-1 self-start text-sm font-medium text-(--accent) underline underline-offset-4 hover:text-(--accent-hover)"
        >
          Ver o código no GitHub
        </a>
      </div>
    </div>
  );
}
