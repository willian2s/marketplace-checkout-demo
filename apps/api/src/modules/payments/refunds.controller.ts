import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Param,
  Post,
} from "@nestjs/common";
import { z } from "zod";
import { IDEMPOTENCY_KEY_PATTERN } from "../../common/idempotency";
import { ZodValidationPipe } from "../../common/zod-validation.pipe";
import { RefundsService } from "./refunds.service";
import type { CreateRefundInput } from "./refunds.service";

export const createRefundSchema = z
  .object({
    subOrderId: z.string().min(1).max(64).optional(),
    amountCents: z.number().int().positive().max(100_000_000).optional(),
  })
  .refine((body) => body.amountCents === undefined || body.subOrderId, {
    message: "Estorno parcial exige o subpedido",
    path: ["subOrderId"],
  });

/**
 * Estornos pedidos pela plataforma. Na demonstração não há login; num
 * sistema real, só o atendimento ou o financeiro chegam aqui.
 */
@Controller("orders/:orderId/refunds")
export class RefundsController {
  constructor(private readonly refunds: RefundsService) {}

  /** O cabeçalho `Idempotency-Key` é obrigatório: repetir não estorna de novo. */
  @Post()
  create(
    @Param("orderId") orderId: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
    @Body(new ZodValidationPipe(createRefundSchema)) body: CreateRefundInput,
  ) {
    if (!idempotencyKey || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException(
        "Cabeçalho Idempotency-Key obrigatório (8 a 100 caracteres)",
      );
    }
    return this.refunds.create(orderId, body, idempotencyKey);
  }
}
