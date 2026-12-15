import { expect, test } from "@playwright/test";
import {
  addToCart,
  openStore,
  payButton,
  PRODUCTS,
  respondAsSeller,
  startCheckout,
  summaryTotal,
  useTestCard,
} from "./support";

test.beforeEach(async ({ page }) => {
  await openStore(page);
});

test("cartão aprovado: valor reservado e o pedido não leva os dados do cartão", async ({
  page,
}) => {
  await addToCart(page, PRODUCTS.camiseta);
  await addToCart(page, PRODUCTS.caneca);
  await startCheckout(page);
  await useTestCard(page, "Aprovado");

  const orderRequest = page.waitForRequest(
    (request) =>
      request.method() === "POST" &&
      new URL(request.url()).pathname === "/orders",
  );
  await payButton(page).click();

  const body = (await orderRequest).postDataJSON() as Record<string, unknown>;
  // Só o token sai do navegador: nem número, nem validade, nem CVV.
  expect(body.cardToken).toMatch(/^tok_fake_approved_/);
  expect(Object.keys(body).sort()).toEqual(
    ["buyerEmail", "cardToken", "items", "paymentMethod", "shipping"].sort(),
  );
  const raw = (await orderRequest).postData() ?? "";
  expect(raw).not.toContain("4000000000000010");
  expect(raw).not.toContain("4000 0000 0000 0010");
  expect(raw).not.toContain("12/30");
  expect(raw).not.toMatch(/cvv|holder|expiry/i);

  await expect(page).toHaveURL(/\/pedidos\//);
  await expect(
    page.getByText("Valor reservado no cartão").first(),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Linha do tempo" }),
  ).toBeVisible();
});

test("cartão recusado: o comprador continua no checkout com o carrinho", async ({
  page,
}) => {
  await addToCart(page, PRODUCTS.camiseta);
  await startCheckout(page);
  await useTestCard(page, "Recusado pelo emissor");
  await payButton(page).click();

  await expect(
    page.getByRole("alert").filter({ hasText: "recusado" }),
  ).toContainText("O pagamento foi recusado pelo emissor do cartão");
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.getByText(PRODUCTS.camiseta)).toBeVisible();
});

test("cupom inválido mostra o motivo e o válido dá desconto", async ({
  page,
}) => {
  await addToCart(page, PRODUCTS.camiseta);
  await addToCart(page, PRODUCTS.caneca);
  await startCheckout(page);
  const total = summaryTotal(page);
  await expect(total).toHaveText("R$ 184,60");

  await page.getByLabel("Código do cupom").fill("NAOEXISTE");
  await page.getByRole("button", { name: "Aplicar" }).click();
  await expect(page.locator("#coupon-error")).toBeVisible();
  await expect(total).toHaveText("R$ 184,60");

  await page.getByLabel("Código do cupom").fill("BEMVINDO10");
  await page.getByRole("button", { name: "Aplicar" }).click();
  await expect(page.getByText("Cupom BEMVINDO10 aplicado")).toBeVisible();
  await expect(total).toHaveText("R$ 169,12");
});

test("troca de modalidade de frete muda o total", async ({ page }) => {
  await addToCart(page, PRODUCTS.caneca);
  await startCheckout(page);
  const total = summaryTotal(page);
  await expect(total).toHaveText("R$ 79,80");

  await page
    .getByRole("group", { name: "Casa Ipê" })
    .getByRole("radio", { name: /Expressa/ })
    .check();
  await expect(total).toHaveText("R$ 91,72");
});

test("Pix: QR Code, simular pagamento e confirmação por webhook", async ({
  page,
}) => {
  await addToCart(page, PRODUCTS.camiseta);
  await startCheckout(page);
  await page.getByRole("radio", { name: "Pix" }).check();
  await payButton(page).click();

  await expect(page).toHaveURL(/\/pedidos\//);
  await expect(page.getByRole("img", { name: /QR Code do Pix/ })).toBeVisible();
  await expect(page.getByLabel("Pix copia e cola")).toHaveValue(/^00020126/);

  await page.getByRole("button", { name: "Simular pagamento" }).click();
  await expect(page.getByText("Pago", { exact: true })).toBeVisible();
  await expect(page.getByText("Webhook recebido")).toBeVisible();
});

test("Pix indisponível quando um vendedor do carrinho só aceita cartão", async ({
  page,
}) => {
  await addToCart(page, PRODUCTS.camiseta);
  await addToCart(page, PRODUCTS.livro);
  await startCheckout(page);

  await expect(page.getByRole("radio", { name: "Pix" })).toBeDisabled();
  await expect(page.locator("#pix-unavailable")).toContainText(
    "Sebo Rio Doce só aceita cartão",
  );
});

test("painel do vendedor: um aceita, outro recusa e só o aceito é cobrado", async ({
  page,
}) => {
  await addToCart(page, PRODUCTS.camiseta);
  await addToCart(page, PRODUCTS.caneca);
  await startCheckout(page);
  await useTestCard(page, "Aprovado");
  await payButton(page).click();
  await expect(page).toHaveURL(/\/pedidos\//);
  const orderId = page.url().split("/pedidos/")[1]!;

  await respondAsSeller(page, "seller-aurora", orderId, "Aceitar");
  await respondAsSeller(page, "seller-ipe", orderId, "Recusar");

  await page.goto(`/pedidos/${orderId}`);
  await expect(
    page.getByText("Cobrado", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("Cobrança capturada")).toBeVisible();
  await expect(
    page
      .getByRole("article")
      .filter({ hasText: "Casa Ipê" })
      .getByText("Recusado pelo vendedor"),
  ).toBeVisible();
});

test("do pedido ao painel: responde como o vendedor, com o pedido em destaque", async ({
  page,
}) => {
  await addToCart(page, PRODUCTS.camiseta);
  await startCheckout(page);
  await useTestCard(page, "Aprovado");
  await payButton(page).click();
  await expect(page).toHaveURL(/\/pedidos\//);
  const orderId = page.url().split("/pedidos/")[1]!;

  await page
    .getByRole("link", { name: "Responder como Ateliê Aurora" })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/vendedor\\?vendedor=seller-aurora&pedido=${orderId}`),
  );
  const highlighted = page.getByRole("article").first();
  await expect(
    highlighted.getByText("Pedido que você acabou de fazer"),
  ).toBeVisible();
  await expect(highlighted).toContainText(orderId.slice(0, 8));
  await highlighted.getByRole("button", { name: "Aceitar" }).click();
  await expect(page.getByText("Pedido aceito.")).toBeVisible();
});
