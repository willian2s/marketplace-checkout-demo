import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PrismaService } from "../src/prisma/prisma.service";
import {
  cardOrder,
  createApp,
  postOrder,
  resetData,
  respond,
  setFreeShipping,
  subOrderOf,
  TEST_ZIP_CODE,
} from "./app";

const AURORA = "seller-aurora"; // comissão 12%, frete grátis a partir de R$ 150
const IPE = "seller-ipe"; // comissão 15%, frete grátis a partir de R$ 250

// Camiseta (R$ 89,90, 250 g) da Aurora + caneca (R$ 64,90, 400 g) da Casa Ipê.
// No Sudeste, cada pacote paga R$ 14,90 no econômico e R$ 26,82 no expresso.
const TWO_SELLERS = [
  { productId: "prod-camiseta", quantity: 1 },
  { productId: "prod-caneca", quantity: 1 },
];

/** Cupons criados por estes testes; os do seed não são tocados. */
const TEST_COUPON_PREFIX = "E2E";

describe("carrinho, frete e cupom (E2E)", () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    await setFreeShipping(app, "seed");
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetData(app);
    await prisma.coupon.deleteMany({
      where: { code: { startsWith: TEST_COUPON_PREFIX } },
    });
  });

  function quote(body: object) {
    return request(app.getHttpServer()).post("/cart/quote").send(body);
  }

  function createCoupon(data: {
    code: string;
    type: string;
    percentageBps?: number;
    amountCents?: number;
    maxDiscountCents?: number;
    minItemsCents?: number;
    maxUses?: number;
    maxUsesPerBuyer?: number;
    sellerId?: string;
  }) {
    return prisma.coupon.create({ data });
  }

  async function couponState(code: string) {
    const coupon = await prisma.coupon.findUniqueOrThrow({ where: { code } });
    const redemptions = await prisma.couponRedemption.findMany({
      where: { couponCode: code },
    });
    return {
      usedCount: coupon.usedCount,
      statuses: redemptions.map((redemption) => redemption.status).sort(),
    };
  }

  describe("cotação", () => {
    it("cota frete por vendedor e calcula o total no servidor", async () => {
      const response = await quote({
        items: TWO_SELLERS,
        shipping: { zipCode: TEST_ZIP_CODE, services: { [IPE]: "express" } },
      }).expect(200);

      expect(response.body.quote.id).toBeTruthy();
      expect(response.body).toMatchObject({
        itemsCents: 15_480,
        shippingCents: 1_490 + 2_682,
        discountCents: 0,
        totalCents: 15_480 + 1_490 + 2_682,
      });
      const [aurora, ipe] = response.body.packages;
      expect(aurora).toMatchObject({
        sellerId: AURORA,
        shippingService: "economy",
        shippingCents: 1_490,
        shippingDays: 4,
        split: { platformCents: 1_079, sellerCents: 7_911 + 1_490 },
      });
      expect(aurora.shippingOptions).toEqual([
        { service: "economy", priceCents: 1_490, deliveryDays: 4, free: false },
        { service: "express", priceCents: 2_682, deliveryDays: 2, free: false },
      ]);
      expect(ipe).toMatchObject({
        sellerId: IPE,
        shippingService: "express",
        shippingCents: 2_682,
        shippingDays: 2,
      });
    });

    it("aplica o frete grátis do vendedor acima do valor mínimo dele", async () => {
      const response = await quote({
        items: [{ productId: "prod-camiseta", quantity: 2 }],
        shipping: { zipCode: TEST_ZIP_CODE },
      }).expect(200);

      expect(response.body.packages[0]).toMatchObject({
        itemsCents: 17_980,
        shippingCents: 0,
      });
      expect(response.body.totalCents).toBe(17_980);
    });

    it("recusa CEP inválido e cupom inexistente", async () => {
      await quote({
        items: TWO_SELLERS,
        shipping: { zipCode: "123" },
      }).expect(400);

      const response = await quote({
        items: TWO_SELLERS,
        shipping: { zipCode: TEST_ZIP_CODE },
        couponCode: "NAOEXISTE",
      }).expect(422);
      expect(response.body.code).toBe("coupon_not_found");
    });

    it("pedido com a cotação vencida ou de outro carrinho não é criado", async () => {
      const quoted = await quote({
        items: TWO_SELLERS,
        shipping: { zipCode: TEST_ZIP_CODE },
      }).expect(200);
      const order = {
        ...cardOrder(TWO_SELLERS),
        shipping: { zipCode: TEST_ZIP_CODE, quoteId: quoted.body.quote.id },
      };

      const mismatch = await postOrder(app, {
        ...order,
        items: [{ productId: "prod-camiseta", quantity: 1 }],
      }).expect(409);
      expect(mismatch.body.code).toBe("quote_mismatch");

      await prisma.shippingQuote.update({
        where: { id: quoted.body.quote.id },
        data: { expiresAt: new Date(Date.now() - 1_000) },
      });
      const expired = await postOrder(app, order).expect(409);
      expect(expired.body.code).toBe("quote_expired");
      expect(await prisma.order.count()).toBe(0);
    });

    it("pedido com a cotação válida usa o frete cotado", async () => {
      const quoted = await quote({
        items: TWO_SELLERS,
        shipping: { zipCode: TEST_ZIP_CODE },
      }).expect(200);

      const response = await postOrder(app, {
        ...cardOrder(TWO_SELLERS),
        shipping: { zipCode: TEST_ZIP_CODE, quoteId: quoted.body.quote.id },
      }).expect(201);
      expect(response.body.totalCents).toBe(quoted.body.totalCents);
    });
  });

  describe("split com frete e cupom", () => {
    it("cupom da plataforma: desconto sai da comissão e o split fecha com o total", async () => {
      await createCoupon({
        code: "E2E10",
        type: "percentage",
        percentageBps: 1_000,
        maxDiscountCents: 3_000,
      });

      const order = (
        await postOrder(app, { ...cardOrder(TWO_SELLERS), couponCode: "e2e10" })
      ).body;
      expect(order).toMatchObject({
        status: "authorized",
        couponCode: "E2E10",
        discountCents: 1_548,
        totalCents: 18_460 - 1_548,
      });
      expect(await couponState("E2E10")).toEqual({
        usedCount: 1,
        statuses: ["confirmed"],
      });

      await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(
        200,
      );
      const captured = (
        await respond(app, IPE, subOrderOf(order, IPE), "accept").expect(200)
      ).body;
      expect(captured.capturedCents).toBe(16_912);

      const dbOrder = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
      });
      const charge = await prisma.fakeGatewayCharge.findUniqueOrThrow({
        where: { id: dbOrder.chargeId! },
      });
      expect(charge.split).toEqual([
        expect.objectContaining({
          recipientId: "rp_fake_platform",
          amount: 2_053 - 1_548,
        }),
        expect.objectContaining({
          recipientId: "rp_fake_seller-aurora",
          amount: 7_911 + 1_490,
        }),
        expect.objectContaining({
          recipientId: "rp_fake_seller-ipe",
          amount: 5_516 + 1_490,
        }),
      ]);
      const splitTotal = (charge.split as { amount: number }[]).reduce(
        (total, rule) => total + rule.amount,
        0,
      );
      expect(splitTotal).toBe(captured.capturedCents);
    });

    it("cupom da loja: só a parte daquele vendedor diminui", async () => {
      await createCoupon({
        code: "E2EAURORA",
        type: "fixed",
        amountCents: 1_500,
        sellerId: AURORA,
      });

      const order = (
        await postOrder(app, {
          ...cardOrder(TWO_SELLERS),
          couponCode: "E2EAURORA",
        }).expect(201)
      ).body;

      expect(order.totalCents).toBe(18_460 - 1_500);
      expect(order.subOrders).toEqual([
        expect.objectContaining({
          sellerId: AURORA,
          discountCents: 1_500,
          platformCents: 1_079,
          sellerCents: 7_911 + 1_490 - 1_500,
        }),
        expect.objectContaining({
          sellerId: IPE,
          discountCents: 0,
          platformCents: 974,
          sellerCents: 5_516 + 1_490,
        }),
      ]);
    });

    it("Pix: a recusa devolve ao comprador o subpedido com frete e desconto", async () => {
      await createCoupon({
        code: "E2EPIX",
        type: "percentage",
        percentageBps: 1_000,
      });
      const order = (
        await postOrder(app, {
          items: TWO_SELLERS,
          paymentMethod: "pix",
          buyerEmail: "comprador@example.com",
          shipping: { zipCode: TEST_ZIP_CODE },
          couponCode: "E2EPIX",
        }).expect(201)
      ).body;
      await request(app.getHttpServer())
        .post(`/demo/orders/${order.id}/pay-pix`)
        .expect(200);

      await respond(app, AURORA, subOrderOf(order, AURORA), "accept").expect(
        200,
      );
      const settled = (
        await respond(app, IPE, subOrderOf(order, IPE), "decline").expect(200)
      ).body;

      const ipe = order.subOrders.find(
        (subOrder: { sellerId: string }) => subOrder.sellerId === IPE,
      );
      expect(settled).toMatchObject({
        status: "partially_refunded",
        refundedCents: ipe.totalCents,
      });
      expect(ipe.totalCents).toBe(6_490 + 1_490 - ipe.discountCents);
      // Um vendedor aceitou: o pedido segue e o cupom continua usado.
      expect((await couponState("E2EPIX")).usedCount).toBe(1);
    });
  });

  describe("uso do cupom", () => {
    it("dois pedidos ao mesmo tempo com o último uso: só um passa", async () => {
      await createCoupon({
        code: "E2EULTIMO",
        type: "fixed",
        amountCents: 1_000,
        maxUses: 1,
      });

      const responses = await Promise.all(
        ["um", "dois"].map((buyer) =>
          postOrder(app, {
            ...cardOrder(TWO_SELLERS),
            buyerEmail: `${buyer}@example.com`,
            couponCode: "E2EULTIMO",
          }),
        ),
      );

      expect(responses.map((response) => response.status).sort()).toEqual([
        201, 422,
      ]);
      const rejected = responses.find((response) => response.status === 422)!;
      expect(rejected.body.code).toBe("coupon_exhausted");
      expect(await couponState("E2EULTIMO")).toEqual({
        usedCount: 1,
        statuses: ["confirmed"],
      });
      // O pedido recusado não fica pela metade no banco.
      expect(await prisma.order.count()).toBe(1);
    });

    it("pedido cancelado devolve o uso", async () => {
      await createCoupon({
        code: "E2ECANCELA",
        type: "fixed",
        amountCents: 1_000,
        maxUses: 1,
      });

      const order = (
        await postOrder(app, {
          ...cardOrder(TWO_SELLERS),
          couponCode: "E2ECANCELA",
        }).expect(201)
      ).body;
      expect((await couponState("E2ECANCELA")).usedCount).toBe(1);

      await respond(app, AURORA, subOrderOf(order, AURORA), "decline").expect(
        200,
      );
      const canceled = (
        await respond(app, IPE, subOrderOf(order, IPE), "decline").expect(200)
      ).body;

      expect(canceled.status).toBe("canceled");
      expect(
        canceled.events.map((event: { type: string }) => event.type),
      ).toContain("coupon.released");
      expect(await couponState("E2ECANCELA")).toEqual({
        usedCount: 0,
        statuses: ["released"],
      });

      // O uso devolvido pode ser usado de novo.
      await postOrder(app, {
        ...cardOrder(TWO_SELLERS),
        couponCode: "E2ECANCELA",
      }).expect(201);
    });

    it("pagamento recusado devolve o uso", async () => {
      await createCoupon({
        code: "E2ERECUSA",
        type: "fixed",
        amountCents: 1_000,
        maxUses: 5,
      });

      const order = (
        await postOrder(app, {
          ...cardOrder(TWO_SELLERS, "declined"),
          couponCode: "E2ERECUSA",
        }).expect(201)
      ).body;

      expect(order.status).toBe("payment_failed");
      expect(await couponState("E2ERECUSA")).toEqual({
        usedCount: 0,
        statuses: ["released"],
      });
    });

    it("limite por comprador conta pelo e-mail, sem guardar o e-mail", async () => {
      await createCoupon({
        code: "E2EUMAVEZ",
        type: "fixed",
        amountCents: 1_000,
        maxUsesPerBuyer: 1,
      });
      const withCoupon = (buyerEmail: string) =>
        postOrder(app, {
          ...cardOrder(TWO_SELLERS),
          buyerEmail,
          couponCode: "E2EUMAVEZ",
        });

      await withCoupon("Maria@Example.com").expect(201);
      const again = await withCoupon("MARIA@example.com").expect(422);
      expect(again.body.code).toBe("coupon_buyer_limit");
      await withCoupon("joao@example.com").expect(201);

      const redemptions = await prisma.couponRedemption.findMany();
      expect(
        redemptions.every(
          (redemption) => !redemption.buyerEmailHash.includes("@"),
        ),
      ).toBe(true);
    });

    it("valor mínimo e cupom de outra loja são recusados", async () => {
      await createCoupon({
        code: "E2EMINIMO",
        type: "fixed",
        amountCents: 1_000,
        minItemsCents: 50_000,
      });
      await createCoupon({
        code: "E2ERIODOCE",
        type: "fixed",
        amountCents: 500,
        sellerId: "seller-rio-doce",
      });

      const minimum = await postOrder(app, {
        ...cardOrder(TWO_SELLERS),
        couponCode: "E2EMINIMO",
      }).expect(422);
      expect(minimum.body.code).toBe("coupon_min_not_reached");

      const otherStore = await postOrder(app, {
        ...cardOrder(TWO_SELLERS),
        couponCode: "E2ERIODOCE",
      }).expect(422);
      expect(otherStore.body.code).toBe("coupon_not_eligible");
    });
  });

  describe("meios de pagamento por vendedor", () => {
    const WITH_SEBO = [
      { productId: "prod-camiseta", quantity: 1 },
      { productId: "prod-livro", quantity: 1 },
    ];

    it("oferece Pix só quando todos os vendedores do carrinho aceitam", async () => {
      const both = (
        await quote({
          items: TWO_SELLERS,
          shipping: { zipCode: TEST_ZIP_CODE },
        }).expect(200)
      ).body;
      expect(both.paymentMethods).toEqual(["credit_card", "pix"]);

      const withSebo = (
        await quote({
          items: WITH_SEBO,
          shipping: { zipCode: TEST_ZIP_CODE },
        }).expect(200)
      ).body;
      expect(withSebo.paymentMethods).toEqual(["credit_card"]);
      expect(
        withSebo.packages.map(
          (pkg: { sellerId: string; acceptsPix: boolean }) => [
            pkg.sellerId,
            pkg.acceptsPix,
          ],
        ),
      ).toEqual([
        [AURORA, true],
        ["seller-rio-doce", false],
      ]);
    });

    it("recusa Pix num carrinho com vendedor que não aceita, sem criar pedido", async () => {
      const response = await postOrder(app, {
        items: WITH_SEBO,
        paymentMethod: "pix",
        buyerEmail: "comprador@example.com",
        shipping: { zipCode: TEST_ZIP_CODE },
      }).expect(422);
      expect(response.body).toMatchObject({
        code: "payment_method_unavailable",
        message:
          "Pix indisponível neste carrinho (Sebo Rio Doce não aceita Pix); pague com cartão",
      });
      expect(await prisma.order.count()).toBe(0);

      // Com cartão, o mesmo carrinho passa.
      await postOrder(app, cardOrder(WITH_SEBO)).expect(201);
    });
  });
});
