import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  // Opcional aqui: `prisma generate` (testes, build da imagem) não conecta
  // no banco. Os comandos que conectam (migrate, db seed) falham sem ela, e a
  // API valida a variável na subida (src/config/env.ts).
  datasource: {
    url: process.env.DATABASE_URL,
  },
});
