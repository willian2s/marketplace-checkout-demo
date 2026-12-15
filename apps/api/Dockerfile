# Imagem da API. O contexto de build é a raiz do repositório.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN npm ci --workspace @checkout-demo/api --workspace @checkout-demo/shared --include-workspace-root
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
# O `prisma generate` (prebuild) carrega o prisma.config.ts, que exige
# DATABASE_URL; a geração não conecta no banco, então um valor fictício basta.
# A URL de verdade só existe na execução (variável do serviço).
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build \
    npm run build -w @checkout-demo/api

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
WORKDIR /app/apps/api
EXPOSE 3001
# Aplica as migrações e o seed antes de subir (idempotentes).
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && npm start"]
