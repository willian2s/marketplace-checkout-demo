"use client";

import { useEffect, useState } from "react";
import { api, ApiError } from "./api";
import type { CartInput, CartQuote, ShippingService } from "./api";
import type { CartItem } from "./cart-store";

const DEBOUNCE_MS = 300;

export interface QuoteState {
  quote: CartQuote | null;
  loading: boolean;
  /** Erro do carrinho (CEP fora da área, frete indisponível...). */
  error: string | null;
  /** Erro só do cupom: o carrinho é cotado de novo sem ele. */
  couponError: string | null;
}

/**
 * Cota o carrinho na API sempre que itens, CEP, modalidades ou cupom mudam.
 * Tudo que tem preço vem daqui; o navegador só manda produtos e escolhas.
 */
export function useQuote(input: {
  items: CartItem[];
  zipCode: string | null;
  services: Record<string, ShippingService>;
  couponCode: string | null;
}): QuoteState {
  const [state, setState] = useState<QuoteState>({
    quote: null,
    loading: false,
    error: null,
    couponError: null,
  });
  const key = JSON.stringify(input);

  useEffect(() => {
    const { items, zipCode, services, couponCode } = JSON.parse(key) as {
      items: CartItem[];
      zipCode: string | null;
      services: Record<string, ShippingService>;
      couponCode: string | null;
    };
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (items.length === 0 || !zipCode) {
        setState({
          quote: null,
          loading: false,
          error: null,
          couponError: null,
        });
        return;
      }
      setState((previous) => ({ ...previous, loading: true }));
      const body: CartInput = {
        items,
        shipping: { zipCode, services },
        ...(couponCode ? { couponCode } : {}),
      };
      try {
        const quote = await api.quote(body);
        if (!cancelled) {
          setState({ quote, loading: false, error: null, couponError: null });
        }
      } catch (error) {
        if (cancelled) return;
        const apiError =
          error instanceof ApiError
            ? error
            : new ApiError(0, "Não foi possível calcular o carrinho.", null);
        if (couponCode && apiError.code?.startsWith("coupon_")) {
          // Cupom recusado: mostra o motivo e cota sem ele.
          try {
            const { couponCode: _ignored, ...withoutCoupon } = body;
            void _ignored;
            const quote = await api.quote(withoutCoupon);
            if (!cancelled) {
              setState({
                quote,
                loading: false,
                error: null,
                couponError: apiError.message,
              });
            }
            return;
          } catch {
            // Cai no erro geral abaixo.
          }
        }
        if (!cancelled) {
          setState({
            quote: null,
            loading: false,
            error: apiError.message,
            couponError: null,
          });
        }
      }
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key]);

  return state;
}
