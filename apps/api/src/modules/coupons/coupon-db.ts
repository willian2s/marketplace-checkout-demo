import { BusinessRuleError } from "../../common/business-rule.error";
import type { Prisma } from "../../generated/prisma/client";
import { recordEvent } from "../orders/order-db";

/** Usos que contam para os limites: reservados (pedido criado) e confirmados (pago). */
const ACTIVE = ["reserved", "confirmed"];

/**
 * Reserva um uso do cupom para o pedido, na mesma transação que cria o pedido.
 *
 * O `UPDATE ... WHERE used_count < max_uses` é a contagem atômica: o
 * PostgreSQL trava a linha do cupom, e um segundo pedido simultâneo espera o
 * primeiro terminar e reavalia a condição com o valor novo. Com o último uso
 * disputado, só um passa. A mesma trava serializa a contagem por comprador,
 * feita logo depois.
 */
export async function reserveCoupon(
  tx: Prisma.TransactionClient,
  input: {
    code: string;
    orderId: string;
    buyerEmailHash: string;
    discountCents: number;
  },
): Promise<void> {
  const updated = await tx.$executeRaw`
    UPDATE coupons SET used_count = used_count + 1
    WHERE code = ${input.code}
      AND (max_uses IS NULL OR used_count < max_uses)`;
  if (updated === 0) {
    throw new BusinessRuleError(422, "coupon_exhausted", "Cupom esgotado");
  }

  const coupon = await tx.coupon.findUniqueOrThrow({
    where: { code: input.code },
  });
  if (coupon.maxUsesPerBuyer !== null) {
    const used = await tx.couponRedemption.count({
      where: {
        couponCode: input.code,
        buyerEmailHash: input.buyerEmailHash,
        status: { in: ACTIVE },
      },
    });
    if (used >= coupon.maxUsesPerBuyer) {
      throw new BusinessRuleError(
        422,
        "coupon_buyer_limit",
        "Cupom já usado o máximo de vezes por este comprador",
      );
    }
  }

  await tx.couponRedemption.create({
    data: {
      couponCode: input.code,
      orderId: input.orderId,
      buyerEmailHash: input.buyerEmailHash,
      status: "reserved",
      discountCents: input.discountCents,
    },
  });
}

/** Pagamento autorizado ou Pix pago: o uso deixa de ser só reserva. */
export async function confirmCoupon(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<void> {
  await tx.couponRedemption.updateMany({
    where: { orderId, status: "reserved" },
    data: { status: "confirmed" },
  });
}

/**
 * Pedido cancelado, recusado por todos ou com pagamento falho/vencido: devolve
 * o uso. A troca de status é condicional, então chamar de novo não devolve
 * duas vezes.
 */
export async function releaseCoupon(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<void> {
  const redemption = await tx.couponRedemption.findUnique({
    where: { orderId },
  });
  if (!redemption) return;

  const { count } = await tx.couponRedemption.updateMany({
    where: { orderId, status: { in: ACTIVE } },
    data: { status: "released" },
  });
  if (count === 0) return;

  await tx.coupon.update({
    where: { code: redemption.couponCode },
    data: { usedCount: { decrement: 1 } },
  });
  await recordEvent(tx, orderId, "coupon.released", {
    code: redemption.couponCode,
  });
}
