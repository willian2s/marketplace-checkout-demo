import { expect, test } from "@playwright/test";

// A tela não depende do tamanho: roda só no desktop.
test.skip(({ isMobile }) => isMobile, "comportamento, não layout");

test("API hibernada: a resposta lenta mostra a tela de espera e depois a loja", async ({
  page,
}) => {
  // Como o Render ao acordar a API: segura a requisição e responde depois.
  await page.route("**/health", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    await route.continue();
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Acordando a demonstração" }),
  ).toBeVisible({ timeout: 4_500 });
  await expect(
    page.getByRole("heading", { name: "Ateliê Aurora" }),
  ).toBeVisible({ timeout: 15_000 });
});

test("API fora do ar: a recusa mostra a tela de espera", async ({ page }) => {
  await page.route("**/health", (route) => route.abort("connectionrefused"));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Acordando a demonstração" }),
  ).toBeVisible();
});
