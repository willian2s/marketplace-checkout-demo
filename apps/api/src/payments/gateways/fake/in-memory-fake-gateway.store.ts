import type {
  FakeChargeRecord,
  FakeEventRecord,
  FakeGatewayStore,
  FakeGatewayTx,
  FakeTransferRecord,
} from "./fake-gateway.store";

/**
 * Versão em memória para testes. As transações rodam uma de cada vez e
 * trabalham sobre uma cópia, que só substitui o estado se a operação terminar
 * sem erro (como um commit).
 */
export class InMemoryFakeGatewayStore implements FakeGatewayStore {
  private state = {
    idempotency: new Map<string, { requestHash: string; resourceId: string }>(),
    recipients: new Map<string, { id: string; name: string }>(),
    charges: new Map<string, FakeChargeRecord>(),
    transfers: new Map<string, FakeTransferRecord>(),
    events: [] as FakeEventRecord[],
  };
  private queue: Promise<unknown> = Promise.resolve();

  transaction<T>(work: (tx: FakeGatewayTx) => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const draft = structuredClone(this.state);
      const result = await work(this.txFor(draft));
      this.state = draft;
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async pendingEvents(limit: number): Promise<FakeEventRecord[]> {
    return this.state.events
      .filter((event) => event.deliveredAt === null)
      .slice(0, limit)
      .map((event) => structuredClone(event));
  }

  async markDelivered(eventId: string, deliveredAt: Date): Promise<void> {
    const event = this.state.events.find(
      (candidate) => candidate.id === eventId,
    );
    if (event) event.deliveredAt = deliveredAt;
  }

  private txFor(draft: InMemoryFakeGatewayStore["state"]): FakeGatewayTx {
    return {
      findIdempotencyKey: async (operation, key) =>
        draft.idempotency.get(`${operation}:${key}`) ?? null,
      saveIdempotencyKey: async (operation, key, requestHash, resourceId) => {
        draft.idempotency.set(`${operation}:${key}`, {
          requestHash,
          resourceId,
        });
      },
      insertRecipient: async (recipient) => {
        draft.recipients.set(recipient.id, { ...recipient });
      },
      recipientExists: async (id) => draft.recipients.has(id),
      insertCharge: async (charge) => {
        draft.charges.set(charge.id, structuredClone(charge));
      },
      findCharge: async (id) => {
        const charge = draft.charges.get(id);
        return charge ? structuredClone(charge) : null;
      },
      updateCharge: async (charge) => {
        draft.charges.set(charge.id, structuredClone(charge));
      },
      insertTransfer: async (transfer) => {
        draft.transfers.set(transfer.id, { ...transfer });
      },
      findTransfer: async (id) => {
        const transfer = draft.transfers.get(id);
        return transfer ? { ...transfer } : null;
      },
      insertEvent: async (event) => {
        draft.events.push(structuredClone(event));
      },
    };
  }
}
