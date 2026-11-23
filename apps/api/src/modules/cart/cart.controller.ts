import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { cartQuoteSchema } from "./cart.schema";
import type { CartInput } from "./cart.schema";
import { CartService } from "./cart.service";
import type { Cart } from "./cart.service";

@Controller("cart")
export class CartController {
  constructor(private readonly cart: CartService) {}

  /**
   * Cota o carrinho: produtos, opções de frete por vendedor, desconto do cupom
   * e total, tudo calculado no servidor. O `quote.id` vai no pedido para
   * garantir que o comprador paga o que viu.
   */
  @Post("quote")
  @HttpCode(200)
  async quote(@Body(new ZodValidationPipe(cartQuoteSchema)) body: CartInput) {
    const { quote, cart } = await this.cart.quote(body);
    return { quote, ...toCartView(cart) };
  }
}

/** O carrinho como a API devolve: sem o hash interno. */
export function toCartView(cart: Cart) {
  return {
    itemsCents: cart.itemsCents,
    shippingCents: cart.shippingCents,
    discountCents: cart.discountCents,
    totalCents: cart.totalCents,
    coupon: cart.coupon,
    paymentMethods: cart.paymentMethods,
    packages: cart.packages.map((pkg) => ({
      sellerId: pkg.sellerId,
      sellerName: pkg.sellerName,
      acceptsPix: pkg.acceptsPix,
      lines: pkg.lines,
      itemsCents: pkg.itemsCents,
      weightGrams: pkg.weightGrams,
      shippingService: pkg.shippingService,
      shippingCents: pkg.shippingCents,
      shippingDays: pkg.shippingDays,
      shippingOptions: pkg.shippingOptions,
      discountCents: pkg.discountCents,
      totalCents: pkg.totalCents,
      split: {
        commissionBps: pkg.commissionBps,
        platformCents: pkg.platformCents,
        sellerCents: pkg.sellerCents,
      },
    })),
  };
}
