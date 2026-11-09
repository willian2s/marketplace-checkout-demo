import swc from "unplugin-swc";
import { defineConfig } from "vitest/config";

// O SWC emite os metadados de decorators de que a injeção do NestJS precisa.
export default defineConfig({
  plugins: [swc.vite({ module: { type: "es6" } })],
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
  },
});
