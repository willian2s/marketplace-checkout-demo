import {
  BadRequestException,
  Controller,
  Get,
  Headers,
  Param,
  Post,
} from "@nestjs/common";
import { IDEMPOTENCY_KEY_PATTERN } from "../../common/idempotency";
import { PayoutsService } from "./payouts.service";

/**
 * Repasses aos vendedores. Na demonstração não há login; num sistema real,
 * só o financeiro pede repasse, e cada vendedor vê só os dele.
 */
@Controller()
export class PayoutsController {
  constructor(private readonly payouts: PayoutsService) {}

  /** Pede o repasse do subpedido. `Idempotency-Key` obrigatório: repetir não transfere de novo. */
  @Post("sub-orders/:subOrderId/payout")
  request(
    @Param("subOrderId") subOrderId: string,
    @Headers("idempotency-key") idempotencyKey: string | undefined,
  ) {
    if (!idempotencyKey || !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      throw new BadRequestException(
        "Cabeçalho Idempotency-Key obrigatório (8 a 100 caracteres)",
      );
    }
    return this.payouts.request(subOrderId, idempotencyKey);
  }

  @Get("payouts/:payoutId")
  get(@Param("payoutId") payoutId: string) {
    return this.payouts.get(payoutId);
  }

  @Get("sellers/:sellerId/payouts")
  listBySeller(@Param("sellerId") sellerId: string) {
    return this.payouts.listBySeller(sellerId);
  }
}
