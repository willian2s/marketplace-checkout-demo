import { z } from "zod";
import { SHIPPING_SERVICES } from "../shipping/shipping-rates";

/**
 * Entrada do carrinho, a mesma na cotação e no pedido. O cliente manda só
 * produtos, quantidades, CEP, modalidade e cupom: nunca preço.
 */
export const cartItemsSchema = z
  .array(
    z.object({
      productId: z.string().min(1).max(64),
      quantity: z.number().int().min(1).max(10),
    }),
  )
  .min(1)
  .max(20);

export const shippingChoiceSchema = z.object({
  zipCode: z.string().regex(/^\d{5}-?\d{3}$/, "CEP inválido"),
  /** Modalidade por vendedor; sem escolha, a econômica. */
  services: z
    .record(z.string().min(1).max(64), z.enum(SHIPPING_SERVICES))
    .optional(),
});

export const couponCodeSchema = z.string().trim().min(3).max(32);

export const cartQuoteSchema = z.object({
  items: cartItemsSchema,
  shipping: shippingChoiceSchema,
  couponCode: couponCodeSchema.optional(),
});

export type CartInput = z.infer<typeof cartQuoteSchema>;
