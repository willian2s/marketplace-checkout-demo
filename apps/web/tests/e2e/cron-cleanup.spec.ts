import { expect, test } from "@playwright/test";
import { CRON_SECRET } from "./secrets";
import {
  addToCart,
  openStore,
  payButton,
  PRODUCTS,
  startCheckout,
  useTestCard,
} from "./support";

// A rota não depende do tamanho da tela: roda só no desktop.
test.skip(({ isMobile }) => isMobile, "rota de servidor");

test("cron da limpeza: exige o segredo da Vercel", async ({ request }) => {
  const response = await request.get("/api/cron/cleanup", {
    headers: { authorization: "Bearer outro-segredo" },
  });
  expect(response.status()).toBe(401);
});

test("cron da limpeza: apaga os pedidos da demonstração", async ({
  page,
  request,
}) => {
  await openStore(page);
  await addToCart(page, PRODUCTS.camiseta);
  await startCheckout(page);
  await useTestCard(page, "Aprovado");
  await payButton(page).click();
  await expect(page).toHaveURL(/\/pedidos\//);
  const orderId = page.url().split("/pedidos/")[1]!;

  const response = await request.get("/api/cron/cleanup", {
    headers: { authorization: `Bearer ${CRON_SECRET}` },
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).deletedOrders).toBeGreaterThanOrEqual(1);

  const apiPort = process.env.WEB_E2E_API_PORT ?? "3101";
  const order = await request.get(
    `http://localhost:${apiPort}/orders/${orderId}`,
  );
  expect(order.status()).toBe(404);
});
