import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";

export const PRODUCTS = {
  camiseta: "Camiseta de algodão orgânico", // Ateliê Aurora (aceita Pix)
  caneca: "Caneca de cerâmica", // Casa Ipê (aceita Pix)
  livro: "Livro usado: romance brasileiro", // Sebo Rio Doce (só cartão)
} as const;

/** Começa do zero: carrinho vazio e vitrine carregada. */
export async function openStore(page: Page): Promise<void> {
  await page.goto("/");
  await page.evaluate(() => window.localStorage.clear());
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Ateliê Aurora" }),
  ).toBeVisible();
}

export async function addToCart(page: Page, product: string): Promise<void> {
  await page
    .getByRole("button", { name: `Adicionar ${product} ao carrinho` })
    .click();
}

/** Vai ao checkout e preenche contato e CEP com os exemplos da tela. */
export async function startCheckout(page: Page): Promise<void> {
  await page.goto("/checkout");
  await page.getByLabel("E-mail").fill("comprador@example.com");
  await page.getByLabel("CEP").fill("01310-100");
  await expect(
    page.getByRole("heading", { name: "Frete por vendedor" }),
  ).toBeVisible();
}

export async function useTestCard(page: Page, label: string): Promise<void> {
  await page
    .getByRole("button", { name: `Usar cartão de teste: ${label}` })
    .click();
}

export function payButton(page: Page) {
  return page.getByRole("button", { name: /^(Pagar|Gerar Pix) R\$/ });
}

/** Total mostrado no resumo do checkout. */
export function summaryTotal(page: Page) {
  return page
    .getByRole("complementary", { name: "Resumo do pedido" })
    .locator("div", { has: page.locator("dt", { hasText: /^Total$/ }) })
    .last()
    .locator("dd");
}

/** Responde pelo painel do vendedor ao subpedido do pedido informado. */
export async function respondAsSeller(
  page: Page,
  sellerId: string,
  orderId: string,
  action: "Aceitar" | "Recusar",
): Promise<void> {
  await page.goto(`/vendedor?vendedor=${sellerId}`);
  const card = page.getByRole("article").filter({
    has: page.getByRole("link", { name: `Pedido ${orderId.slice(0, 8)}` }),
  });
  await card.getByRole("button", { name: action }).click();
  await expect(
    page.getByRole("status").filter({ hasText: /Pedido (aceito|recusado)/ }),
  ).toBeVisible();
}
