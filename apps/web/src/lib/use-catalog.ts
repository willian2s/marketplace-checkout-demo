"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import type { CatalogSeller } from "./api";

/** Catálogo da API (vendedores e produtos do seed). */
export function useCatalog(): {
  sellers: CatalogSeller[] | null;
  error: string | null;
} {
  const [sellers, setSellers] = useState<CatalogSeller[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .catalog()
      .then((data) => {
        if (!cancelled) setSellers(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : "Não foi possível carregar os produtos.",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { sellers, error };
}
