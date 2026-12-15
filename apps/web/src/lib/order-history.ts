"use client";

import { useSyncExternalStore } from "react";

/**
 * Pedidos feitos neste navegador, só o id. A API não lista pedidos do
 * comprador (não há login), então "Meus pedidos" lembra o que foi feito
 * aqui e busca cada pedido pelo id, como o link do acompanhamento.
 */
const STORAGE_KEY = "checkout-demo:orders";
const MAX_ORDERS = 20;
const EMPTY: string[] = [];

let ids: string[] = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load(): string[] {
  if (loaded) return ids;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      ids = parsed
        .filter((id): id is string => typeof id === "string" && id.length > 0)
        .slice(0, MAX_ORDERS);
    }
  } catch {
    ids = EMPTY;
  }
  return ids;
}

function save(next: string[]): void {
  ids = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Sem armazenamento (aba anônima): a lista vale só nesta página.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useOrderHistory(): string[] {
  return useSyncExternalStore(subscribe, load, () => EMPTY);
}

export const orderHistory = {
  /** O mais recente primeiro; repetir o id só o traz para o topo. */
  add(orderId: string): void {
    save(
      [orderId, ...load().filter((id) => id !== orderId)].slice(0, MAX_ORDERS),
    );
  },
  /**
   * Guarda um pedido aberto pelo link (ou feito antes desta lista existir),
   * sem mexer na ordem se ele já está lá.
   */
  remember(orderId: string): void {
    if (!load().includes(orderId)) orderHistory.add(orderId);
  },
  /** Tira pedidos que a API não tem mais (a limpeza diária apaga tudo). */
  remove(orderIds: string[]): void {
    if (orderIds.length === 0) return;
    save(load().filter((id) => !orderIds.includes(id)));
  },
};
