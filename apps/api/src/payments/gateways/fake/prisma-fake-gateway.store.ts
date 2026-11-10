import { cents } from "@checkout-demo/shared";
import { Prisma } from "../../../generated/prisma/client";
import { GatewayUnavailableError } from "../../gateway.errors";
import type { PrismaService } from "../../../prisma/prisma.service";
import type { SplitRule } from "../../gateway.port";
import type {
  FakeChargeRecord,
  FakeEventRecord,
  FakeGatewayStore,
  FakeGatewayTx,
  FakeWireEvent,
} from "./fake-gateway.store";

type ChargeRow = Prisma.FakeGatewayChargeGetPayload<object>;

function toChargeRecord(row: ChargeRow): FakeChargeRecord {
  return {
    id: row.id,
    method: row.method as FakeChargeRecord["method"],
    status: row.status as FakeChargeRecord["status"],
    amount: cents(row.amountCents),
    capturedAmount: cents(row.capturedCents),
    refundedAmount: cents(row.refundedCents),
    failureReason: row.failureReason,
    split: (row.split as SplitRule[] | null) ?? null,
    pixQrCode: row.pixQrCode,
    pixExpiresAt: row.pixExpiresAt,
  };
}

function toChargeData(charge: FakeChargeRecord) {
  return {
    method: charge.method,
    status: charge.status,
    amountCents: charge.amount,
    capturedCents: charge.capturedAmount,
    refundedCents: charge.refundedAmount,
    failureReason: charge.failureReason,
    split: (charge.split ?? undefined) as Prisma.InputJsonValue | undefined,
    pixQrCode: charge.pixQrCode,
    pixExpiresAt: charge.pixExpiresAt,
  };
}

/** Estado do gateway falso no PostgreSQL, para a demonstração sobreviver a reinícios. */
export class PrismaFakeGatewayStore implements FakeGatewayStore {
  constructor(private readonly prisma: PrismaService) {}

  async transaction<T>(work: (tx: FakeGatewayTx) => Promise<T>): Promise<T> {
    // Serializable: duas operações na mesma cobrança não se atropelam; a
    // perdedora falha como erro temporário (um provedor real responderia
    // 409 ou 429), e quem chamou repete com a mesma chave.
    try {
      return await this.prisma.$transaction(
        (client) => work(this.txFor(client)),
        { isolationLevel: "Serializable" },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === "P2034" || error.code === "P2002")
      ) {
        throw new GatewayUnavailableError(
          "Operação concorrente no gateway falso, tente de novo",
        );
      }
      throw error;
    }
  }

  async pendingEvents(limit: number): Promise<FakeEventRecord[]> {
    const rows = await this.prisma.fakeGatewayEvent.findMany({
      where: { deliveredAt: null },
      orderBy: { createdAt: "asc" },
      take: limit,
    });
    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      payload: row.payload as unknown as FakeWireEvent,
      createdAt: row.createdAt,
      deliveredAt: row.deliveredAt,
    }));
  }

  async markDelivered(eventId: string, deliveredAt: Date): Promise<void> {
    await this.prisma.fakeGatewayEvent.update({
      where: { id: eventId },
      data: { deliveredAt },
    });
  }

  private txFor(client: Prisma.TransactionClient): FakeGatewayTx {
    return {
      findIdempotencyKey: (operation, key) =>
        client.fakeGatewayIdempotencyKey.findUnique({
          where: { operation_key: { operation, key } },
          select: { requestHash: true, resourceId: true },
        }),
      saveIdempotencyKey: async (operation, key, requestHash, resourceId) => {
        await client.fakeGatewayIdempotencyKey.create({
          data: { operation, key, requestHash, resourceId },
        });
      },
      insertRecipient: async (recipient) => {
        await client.fakeGatewayRecipient.create({ data: recipient });
      },
      recipientExists: async (id) =>
        (await client.fakeGatewayRecipient.count({ where: { id } })) > 0,
      insertCharge: async (charge) => {
        await client.fakeGatewayCharge.create({
          data: { id: charge.id, ...toChargeData(charge) },
        });
      },
      findCharge: async (id) => {
        const row = await client.fakeGatewayCharge.findUnique({
          where: { id },
        });
        return row ? toChargeRecord(row) : null;
      },
      updateCharge: async (charge) => {
        await client.fakeGatewayCharge.update({
          where: { id: charge.id },
          data: toChargeData(charge),
        });
      },
      insertTransfer: async (transfer) => {
        await client.fakeGatewayTransfer.create({
          data: {
            id: transfer.id,
            recipientId: transfer.recipientId,
            amountCents: transfer.amount,
            status: transfer.status,
          },
        });
      },
      findTransfer: async (id) => {
        const row = await client.fakeGatewayTransfer.findUnique({
          where: { id },
        });
        return row
          ? {
              id: row.id,
              recipientId: row.recipientId,
              amount: cents(row.amountCents),
              status: row.status as "pending" | "paid" | "failed",
            }
          : null;
      },
      insertEvent: async (event) => {
        await client.fakeGatewayEvent.create({
          data: {
            id: event.id,
            type: event.type,
            payload: event.payload as unknown as Prisma.InputJsonValue,
            createdAt: event.createdAt,
          },
        });
      },
    };
  }
}
