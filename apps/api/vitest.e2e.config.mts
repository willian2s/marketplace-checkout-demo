import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

/**
 * E2E da API com PostgreSQL real e o gateway falso. Usa um banco próprio
 * (`checkout_test`), recriado a cada execução. Os arquivos rodam em série,
 * porque compartilham o banco.
 */
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test-e2e/**/*.e2e.test.ts"],
    environment: "node",
    globalSetup: ["test-e2e/global-setup.ts"],
    setupFiles: ["test-e2e/env.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
