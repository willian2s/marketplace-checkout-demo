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
# Sem DATABASE_URL no build: a URL só existe na execução (variável do serviço).
RUN npm run build -w @checkout-demo/api

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app /app
WORKDIR /app/apps/api
EXPOSE 3001
# Aplica as migrações e o seed antes de subir (idempotentes).
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && npm start"]
