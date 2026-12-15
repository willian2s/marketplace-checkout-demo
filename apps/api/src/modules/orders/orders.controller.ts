import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
} from "@nestjs/common";
import { CARD_TOKEN_MAX_LENGTH } from "@checkout-demo/shared";
import { z } from "zod";
import { IDEMPOTENCY_KEY_PATTERN } from "../../common/idempotency";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import {
  cartItemsSchema,
  couponCodeSchema,
  shippingChoiceSchema,
} from "../cart/cart.schema";
import { OrdersService } from "./orders.service";
import type { CreateOrderInput } from "./orders.service";

const createOrderSchema = z
  .object({
    items: cartItemsSchema,
    /** `quoteId`: a cotação mostrada; se venceu ou mudou, o pedido não é criado. */
    shipping: shippingChoiceSchema.extend({ quoteId: z.uuid().optional() }),
    couponCode: couponCodeSchema.optional(),
    paymentMethod: z.enum(["credit_card", "pix"]),
    cardToken: z.string().min(1).max(CARD_TOKEN_MAX_LENGTH).optional(),
    buyerEmail: z.email().max(254),
  })
  .refine((body) => body.paymentMethod !== "credit_card" || body.cardToken, {
    message: "Cartão exige token",
    path: ["cardToken"],
  });

@Controller("orders")
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  /** Cria o pedido. O cabeçalho `Idempotency-Key` é obrigatório: repetir não cobra de novo. */
  @Post()
  create(
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(createOrderSchema)) body: CreateOrderInput,
  ) {
    if (!idempotencyKey || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException(
        "Cabeçalho Idempotency-Key obrigatório (8 a 100 caracteres)",
      );
    }
    return this.orders.create(body, idempotencyKey);
  }

  @Get(":orderId")
  get(@Param("orderId") orderId: string) {
    return this.orders.get(orderId);
  }
}
