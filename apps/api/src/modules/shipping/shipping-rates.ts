import { cents, ZERO } from "@checkout-demo/shared";
import type { Cents } from "@checkout-demo/shared";

/**
 * Frete simulado por tabela: faixa de CEP de destino e peso do pacote. Cada
 * vendedor envia o seu pacote, então a cotação é por vendedor. Não há
 * transportadora real; trocar a tabela por uma API de frete muda só a
 * origem das linhas, não o resto do checkout.
 */
export const SHIPPING_SERVICES = ["economy", "express"] as const;
export type ShippingService = (typeof SHIPPING_SERVICES)[number];

export interface ShippingRateRow {
  service: string;
  zipStart: string;
  zipEnd: string;
  maxWeightGrams: number;
  priceCents: number;
  deliveryDays: number;
}

export interface ShippingOption {
  service: ShippingService;
  priceCents: Cents;
  deliveryDays: number;
  /** Frete grátis do vendedor (pedido acima do valor mínimo dele). */
  free: boolean;
}

export interface ShippingPackage {
  zipCode: string;
  weightGrams: number;
  itemsCents: Cents;
  freeShippingThresholdCents: number | null;
}

/** CEP só com os 8 dígitos; `null` se não for um CEP. */
export function normalizeZipCode(zipCode: string): string | null {
  const digits = zipCode.replace(/\D/g, "");
  return digits.length === 8 ? digits : null;
}

/**
 * Opções de envio de um pacote, uma por modalidade atendida. Para cada
 * modalidade vale a menor faixa de peso que comporta o pacote; sem faixa,
 * a modalidade não atende aquele CEP ou peso.
 */
export function quotePackage(
  rates: readonly ShippingRateRow[],
  pkg: ShippingPackage,
): ShippingOption[] {
  const free =
    pkg.freeShippingThresholdCents !== null &&
    pkg.itemsCents >= pkg.freeShippingThresholdCents;

  return SHIPPING_SERVICES.flatMap((service) => {
    const rate = rates
      .filter(
        (candidate) =>
          candidate.service === service &&
          candidate.zipStart <= pkg.zipCode &&
          pkg.zipCode <= candidate.zipEnd &&
          candidate.maxWeightGrams >= pkg.weightGrams,
      )
      .sort((a, b) => a.maxWeightGrams - b.maxWeightGrams)[0];
    if (!rate) return [];
    return [
      {
        service,
        priceCents: free ? ZERO : cents(rate.priceCents),
        deliveryDays: rate.deliveryDays,
        free,
      },
    ];
  });
}
