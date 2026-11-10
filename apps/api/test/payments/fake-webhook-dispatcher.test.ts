import { cents, fakeCardToken } from "@checkout-demo/shared";
import { describe, expect, it } from "vitest";
import { FakeGateway } from "../../src/payments/gateways/fake/fake-gateway";
import { FakeWebhookDispatcher } from "../../src/payments/gateways/fake/fake-webhook-dispatcher";
import { InMemoryFakeGatewayStore } from "../../src/payments/gateways/fake/in-memory-fake-gateway.store";
import { FAKE_SIGNATURE_HEADER } from "../../src/payments/gateways/fake/webhook-signature";

const SECRET = "segredo-de-teste-com-mais-de-32-caracteres";
const NOW = new Date("2026-11-10T12:00:00Z");

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: string;
}

function setup(responses: (number | Error)[] = []) {
  const store = new InMemoryFakeGatewayStore();
  let sequence = 0;
  const gateway = new FakeGateway(store, {
    webhookSecret: SECRET,
    now: () => NOW,
    newId: (prefix) => `${prefix}_${++sequence}`,
  });
  const sent: Sent[] = [];
  const fakeFetch = (async (url: string, init: RequestInit) => {
    sent.push({
      url,
      headers: init.headers as Record<string, string>,
      body: init.body as string,
    });
    const next = responses.shift() ?? 200;
    if (next instanceof Error) throw next;
    return new Response(null, { status: next });
  }) as unknown as typeof fetch;
  const dispatcher = new FakeWebhookDispatcher(store, {
    webhookSecret: SECRET,
    url: () => "http://api.test/webhooks/fake",
    now: () => NOW,
    fetch: fakeFetch,
  });
  return { store, gateway, dispatcher, sent };
}

async function twoEvents(gateway: FakeGateway) {
  for (const key of ["a", "b"]) {
    await gateway.authorizeCard({
      cardToken: fakeCardToken("declined", key),
      amount: cents(100),
      idempotencyKey: key,
    });
  }
}

describe("FakeWebhookDispatcher", () => {
  it("entrega os eventos assinados, na ordem, e marca como entregues", async () => {
    const { store, gateway, dispatcher, sent } = setup();
    await twoEvents(gateway);

    expect(await dispatcher.deliverPending()).toEqual({
      delivered: 2,
      failed: 0,
    });
    expect(sent).toHaveLength(2);
    expect(JSON.parse(sent[0]!.body)).toMatchObject({
      type: "charge.payment_failed",
      data: { charge_id: "ch_fake_1" },
    });
    expect(sent[0]!.headers[FAKE_SIGNATURE_HEADER]).toMatch(
      /^t=\d+,v1=[0-9a-f]{64}$/,
    );
    // A assinatura confere com o verificador do próprio gateway.
    expect(
      gateway.parseWebhook({
        headers: sent[0]!.headers,
        rawBody: sent[0]!.body,
      }),
    ).toMatchObject({ chargeId: "ch_fake_1" });
    expect(await store.pendingEvents(10)).toEqual([]);
  });

  it("para na primeira falha e entrega o resto na próxima rodada", async () => {
    const { store, gateway, dispatcher, sent } = setup([200, 500]);
    await twoEvents(gateway);

    expect(await dispatcher.deliverPending()).toEqual({
      delivered: 1,
      failed: 1,
    });
    expect(await store.pendingEvents(10)).toHaveLength(1);

    expect(await dispatcher.deliverPending()).toEqual({
      delivered: 1,
      failed: 0,
    });
    expect(sent).toHaveLength(3);
    expect(sent[1]!.body).toBe(sent[2]!.body);
  });

  it("erro de rede não perde o evento", async () => {
    const { store, gateway, dispatcher } = setup([new Error("ECONNREFUSED")]);
    await twoEvents(gateway);

    expect(await dispatcher.deliverPending()).toEqual({
      delivered: 0,
      failed: 2,
    });
    expect(await store.pendingEvents(10)).toHaveLength(2);
  });
});
