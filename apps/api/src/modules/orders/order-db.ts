import { Prisma } from "../../generated/prisma/client";
import type { PrismaService } from "../../prisma/prisma.service";
import {
  assertOrderTransition,
  assertSubOrderTransition,
} from "./order-status";
import type { OrderStatus, SubOrderStatus } from "./order-status";

/** Cliente fora ou dentro de uma transação. */
export type Db = PrismaService | Prisma.TransactionClient;

/**
 * Transição condicional ao status atual (`WHERE status = <de>`). Devolve
 * `false` se outra requisição já mudou o pedido.
 */
export async function moveOrder(
  tx: Db,
  orderId: string,
  from: OrderStatus,
  to: OrderStatus,
  data: Prisma.OrderUpdateManyMutationInput = {},
): Promise<boolean> {
  assertOrderTransition(from, to);
  const { count } = await tx.order.updateMany({
    where: { id: orderId, status: from },
    data: { ...data, status: to },
  });
  return count === 1;
}

export async function moveSubOrders(
  tx: Db,
  orderId: string,
  from: SubOrderStatus,
  to: SubOrderStatus,
): Promise<void> {
  assertSubOrderTransition(from, to);
  await tx.subOrder.updateMany({
    where: { orderId, status: from },
    data: { status: to },
  });
}

/** Linha do tempo do pedido. Nunca leva dados pessoais. */
export async function recordEvent(
  tx: Db,
  orderId: string,
  type: string,
  data: Prisma.InputJsonValue | null,
): Promise<void> {
  await tx.orderEvent.create({
    data: { orderId, type, data: data ?? Prisma.JsonNull },
  });
}

/** Trava a linha do pedido até o fim da transação (operações que leem e depois escrevem). */
export async function lockOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
): Promise<void> {
  await tx.$queryRaw`SELECT id FROM orders WHERE id = ${orderId} FOR UPDATE`;
}
