import { createHash } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { add, cents, multiply, ZERO } from "@checkout-demo/shared";
import type { Cents } from "@checkout-demo/shared";
import { BusinessRuleError } from "../../common/business-rule.error";
import type { PaymentMethod } from "../../payments/gateway.port";
import { NotFoundError } from "../../common/domain-errors";
import { ENV } from "../../config/config.module";
import type { Env } from "../../config/env";
import type { Prisma } from "../../generated/prisma/client";
import { PrismaService } from "../../prisma/prisma.service";
import {
  assertCouponApplies,
  couponNotFound,
  noDiscountError,
  normalizeCouponCode,
} from "../coupons/coupon-rules";
import type { CouponType } from "../coupons/coupon-rules";
import { normalizeZipCode, quotePackage } from "../shipping/shipping-rates";
import type {
  ShippingOption,
  ShippingService,
} from "../shipping/shipping-rates";
import type { CartInput } from "./cart.schema";
import { priceCart } from "./pricing";
import type { CouponEffect, PricedPackage } from "./pricing";

type ProductRow = Prisma.ProductGetPayload<{ include: { seller: true } }>;

export interface CartLine {
  productId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
}

export interface CartPackage extends PricedPackage {
  sellerName: string;
  acceptsPix: boolean;
  lines: CartLine[];
  weightGrams: number;
  shippingService: ShippingService;
  shippingDays: number;
  shippingOptions: ShippingOption[];
}

/** Carrinho calculado no servidor: o que o comprador vê e o que vira pedido. */
export interface Cart {
  packages: CartPackage[];
  /** Cartão sempre; Pix só se todos os vendedores do carrinho aceitarem. */
  paymentMethods: PaymentMethod[];
  itemsCents: Cents;
  shippingCents: Cents;
  discountCents: Cents;
  totalCents: Cents;
  coupon: {
    code: string;
    type: CouponType;
    sponsor: "platform" | "seller";
    sellerId: string | null;
  } | null;
  /** Hash dos itens e do CEP, para conferir a cotação na confirmação. */
  cartHash: string;
}

/** Preço de cada modalidade por vendedor, como foi mostrado na cotação. */
type QuotedOptions = Record<string, Partial<Record<ShippingService, number>>>;

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Calcula produtos, frete, cupom e split. Não reserva nada. */
  async price(input: CartInput, now = new Date()): Promise<Cart> {
    const zipCode = normalizeZipCode(input.shipping.zipCode);
    if (!zipCode) {
      throw new BusinessRuleError(422, "invalid_zip_code", "CEP inválido");
    }

    const products = await this.loadProducts(input.items);
    const rates = await this.prisma.shippingRate.findMany();

    // Um pacote por vendedor, na ordem do id (a mesma dos subpedidos).
    const groups = new Map<
      string,
      { lines: CartLine[]; product: ProductRow; weightGrams: number }
    >();
    for (const item of input.items) {
      const product = products.get(item.productId)!;
      const group = groups.get(product.sellerId) ?? {
        lines: [],
        product,
        weightGrams: 0,
      };
      group.lines.push({
        productId: product.id,
        name: product.name,
        unitPriceCents: product.priceCents,
        quantity: item.quantity,
      });
      group.weightGrams += product.weightGrams * item.quantity;
      groups.set(product.sellerId, group);
    }

    const sellers = [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([sellerId, group]) => {
        const seller = group.product.seller;
        const itemsCents = add(
          ZERO,
          ...group.lines.map((line) =>
            multiply(cents(line.unitPriceCents), line.quantity),
          ),
        );
        const options = quotePackage(rates, {
          zipCode,
          weightGrams: group.weightGrams,
          itemsCents,
          freeShippingThresholdCents: seller.freeShippingThresholdCents,
        });
        const service = input.shipping.services?.[sellerId] ?? "economy";
        const chosen = options.find((option) => option.service === service);
        if (!chosen) {
          throw new BusinessRuleError(
            422,
            "shipping_unavailable",
            `Entrega ${service === "express" ? "expressa" : "econômica"} indisponível para ${seller.name} neste CEP`,
          );
        }
        return { seller, group, itemsCents, options, chosen };
      });

    const itemsBySeller = new Map(
      sellers.map(({ seller, itemsCents }) => [
        seller.id,
        itemsCents as number,
      ]),
    );
    const coupon = input.couponCode
      ? await this.loadCoupon(input.couponCode, itemsBySeller, now)
      : null;

    const priced = priceCart(
      sellers.map(({ seller, itemsCents, chosen }) => ({
        sellerId: seller.id,
        commissionBps: seller.commissionBps,
        itemsCents,
        shippingCents: chosen.priceCents,
      })),
      coupon?.effect ?? null,
    );
    if (coupon && priced.discountCents === 0) throw noDiscountError();

    return {
      paymentMethods: sellers.every(({ seller }) => seller.acceptsPix)
        ? ["credit_card", "pix"]
        : ["credit_card"],
      packages: priced.packages.map((pkg, index) => {
        const { seller, group, options, chosen } = sellers[index]!;
        return {
          ...pkg,
          sellerName: seller.name,
          acceptsPix: seller.acceptsPix,
          lines: group.lines,
          weightGrams: group.weightGrams,
          shippingService: chosen.service,
          shippingDays: chosen.deliveryDays,
          shippingOptions: options,
        };
      }),
      itemsCents: priced.itemsCents,
      shippingCents: priced.shippingCents,
      discountCents: priced.discountCents,
      totalCents: priced.totalCents,
      coupon: coupon
        ? {
            code: coupon.code,
            type: coupon.effect.type,
            sponsor: coupon.effect.sponsorSellerId ? "seller" : "platform",
            sellerId: coupon.effect.sponsorSellerId,
          }
        : null,
      cartHash: hashCart(input.items, zipCode),
    };
  }

  /**
   * Cotação para mostrar ao comprador: o carrinho calculado, mais um id com
   * validade curta. O pedido que trouxer esse id é conferido contra ela.
   */
  async quote(input: CartInput, now = new Date()) {
    const cart = await this.price(input, now);
    const options: QuotedOptions = {};
    for (const pkg of cart.packages) {
      options[pkg.sellerId] = Object.fromEntries(
        pkg.shippingOptions.map((option) => [
          option.service,
          option.priceCents,
        ]),
      );
    }
    const quote = await this.prisma.shippingQuote.create({
      data: {
        cartHash: cart.cartHash,
        options,
        expiresAt: new Date(
          now.getTime() + this.env.SHIPPING_QUOTE_TTL_SECONDS * 1000,
        ),
      },
    });
    return { quote: { id: quote.id, expiresAt: quote.expiresAt }, cart };
  }

  /**
   * Na confirmação, o frete já foi calculado de novo (`price`). Se a cotação
   * mostrada venceu, é de outro carrinho ou o preço mudou, o pedido não é
   * criado: o comprador vê o valor novo antes de pagar.
   */
  async assertQuote(quoteId: string, cart: Cart, now = new Date()) {
    const quote = await this.prisma.shippingQuote.findUnique({
      where: { id: quoteId },
    });
    if (!quote || quote.expiresAt <= now) {
      throw new BusinessRuleError(
        409,
        "quote_expired",
        "Cotação de frete vencida; refaça a cotação",
      );
    }
    if (quote.cartHash !== cart.cartHash) {
      throw new BusinessRuleError(
        409,
        "quote_mismatch",
        "A cotação é de outro carrinho ou CEP; refaça a cotação",
      );
    }
    const options = quote.options as QuotedOptions;
    const changed = cart.packages.some(
      (pkg) =>
        options[pkg.sellerId]?.[pkg.shippingService] !== pkg.shippingCents,
    );
    if (changed) {
      throw new BusinessRuleError(
        409,
        "quote_changed",
        "O valor do frete mudou; confira a nova cotação",
      );
    }
  }

  private async loadProducts(
    items: CartInput["items"],
  ): Promise<Map<string, ProductRow>> {
    const ids = [...new Set(items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      where: { id: { in: ids } },
      include: { seller: true },
    });
    if (products.length !== ids.length) {
      throw new NotFoundError("Produto não encontrado");
    }
    return new Map(products.map((product) => [product.id, product]));
  }

  private async loadCoupon(
    rawCode: string,
    itemsBySeller: ReadonlyMap<string, number>,
    now: Date,
  ): Promise<{ code: string; effect: CouponEffect }> {
    const code = normalizeCouponCode(rawCode);
    const coupon = await this.prisma.coupon.findUnique({ where: { code } });
    if (!coupon) throw couponNotFound();
    assertCouponApplies(coupon, itemsBySeller, now);
    return {
      code,
      effect: {
        type: coupon.type as CouponType,
        percentageBps: coupon.percentageBps,
        amountCents: coupon.amountCents,
        maxDiscountCents: coupon.maxDiscountCents,
        sponsorSellerId: coupon.sellerId,
      },
    };
  }
}

/** Mesmo carrinho e mesmo CEP dão o mesmo hash, em qualquer ordem dos itens. */
function hashCart(items: CartInput["items"], zipCode: string): string {
  const quantities = new Map<string, number>();
  for (const item of items) {
    quantities.set(
      item.productId,
      (quantities.get(item.productId) ?? 0) + item.quantity,
    );
  }
  const normalized = [...quantities.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return createHash("sha256")
    .update(JSON.stringify({ items: normalized, zipCode }))
    .digest("hex");
}
