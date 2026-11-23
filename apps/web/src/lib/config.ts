/**
 * Configuração pública do checkout. `NEXT_PUBLIC_*` vai para o navegador e é
 * fixada no build: nada aqui é segredo.
 */
export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001"
).replace(/\/$/, "");

export const REPOSITORY_URL =
  process.env.NEXT_PUBLIC_REPOSITORY_URL ??
  "https://github.com/willian2s/marketplace-checkout-demo";

export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.mwconsulting.dev.br";
