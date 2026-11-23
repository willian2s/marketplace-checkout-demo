"use client";

import { useSyncExternalStore } from "react";

/**
 * Carrinho no navegador: só produto e quantidade. Preço, frete e desconto
 * vêm sempre da API (o navegador nunca manda preço).
 */
export interface CartItem {
  productId: string;
  quantity: number;
}

const STORAGE_KEY = "checkout-demo:cart";
const MAX_QUANTITY = 10;
const EMPTY: CartItem[] = [];

let items: CartItem[] = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load(): CartItem[] {
  if (loaded) return items;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      items = parsed.filter(
        (item): item is CartItem =>
          typeof item?.productId === "string" &&
          Number.isInteger(item?.quantity) &&
          item.quantity > 0,
      );
    }
  } catch {
    items = EMPTY;
  }
  return items;
}

function save(next: CartItem[]): void {
  items = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Sem armazenamento (aba anônima): o carrinho vale só nesta página.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCart(): CartItem[] {
  return useSyncExternalStore(subscribe, load, () => EMPTY);
}

export const cart = {
  add(productId: string): void {
    const current = load();
    const existing = current.find((item) => item.productId === productId);
    save(
      existing
        ? current.map((item) =>
            item.productId === productId
              ? { ...item, quantity: Math.min(item.quantity + 1, MAX_QUANTITY) }
              : item,
          )
        : [...current, { productId, quantity: 1 }],
    );
  },
  setQuantity(productId: string, quantity: number): void {
    const current = load();
    save(
      quantity <= 0
        ? current.filter((item) => item.productId !== productId)
        : current.map((item) =>
            item.productId === productId
              ? { ...item, quantity: Math.min(quantity, MAX_QUANTITY) }
              : item,
          ),
    );
  },
  clear(): void {
    save(EMPTY);
  },
};
