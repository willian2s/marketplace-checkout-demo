"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import type { CheckoutConfig } from "./api";

/**
 * Gateway dos pedidos novos. Até a resposta chegar (ou se falhar), vale o
 * gateway falso, que é o da demonstração pública.
 */
export function useCheckoutConfig(): CheckoutConfig | null {
  const [config, setConfig] = useState<CheckoutConfig | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .checkoutConfig()
      .then((data) => {
        if (!cancelled) setConfig(data);
      })
      .catch(() => {
        if (!cancelled) setConfig({ gateway: "fake", cardEncryptionKey: null });
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return config;
}
