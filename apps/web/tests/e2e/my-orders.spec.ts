import { expect, test } from "@playwright/test";
import {
  addToCart,
  openStore,
  payButton,
  PRODUCTS,
  startCheckout,
  useTestCard,
} from "./support";

test.beforeEach(async ({ page }) => {
  await openStore(page);
});

test("sem pedidos: Meus pedidos convida a ver os produtos", async ({
  page,
}) => {
  await page.getByRole("link", { name: "Meus pedidos" }).first().click();
  await expect(page).toHaveURL(/\/pedidos$/);
  await expect(
    page.getByRole("heading", { name: "Nenhum pedido por aqui" }),
  ).toBeVisible();
});

test("o pedido feito aparece em Meus pedidos e abre o acompanhamento", async ({
  page,
}) => {
  await addToCart(page, PRODUCTS.camiseta);
  await startCheckout(page);
  await useTestCard(page, "Aprovado");
  await payButton(page).click();
  await expect(page).toHaveURL(/\/pedidos\/[0-9a-f-]{36}$/);
  const orderId = page.url().split("/pedidos/")[1]?.slice(0, 8) ?? "";

  await page.getByRole("link", { name: "Meus pedidos" }).first().click();
  const link = page.getByRole("link", {
    name: `Pedido ${orderId}`,
    exact: true,
  });
  await expect(link).toBeVisible();
  await expect(page.getByText("Valor reservado no cartão")).toBeVisible();

  await page
    .getByRole("link", { name: `Acompanhar o pedido ${orderId}` })
    .click();
  await expect(
    page.getByRole("heading", { name: `Pedido ${orderId}` }),
  ).toBeVisible();
});

test("pedido apagado pela limpeza sai da lista", async ({ page }) => {
  await page.evaluate(() =>
    window.localStorage.setItem(
      "checkout-demo:orders",
      JSON.stringify(["00000000-0000-4000-8000-000000000000"]),
    ),
  );
  await page.goto("/pedidos");
  await expect(
    page.getByRole("heading", { name: "Nenhum pedido por aqui" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.localStorage.getItem("checkout-demo:orders"),
    ),
  ).toBe("[]");
});
