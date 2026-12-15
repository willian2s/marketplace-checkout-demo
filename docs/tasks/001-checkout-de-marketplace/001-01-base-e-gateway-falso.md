# TASK 001-01 — Base do monorepo, porta de gateway e gateway falso

## Objective

Criar o repositório com a estrutura da spec 001 (seção 1) e a porta de gateway com o gateway falso (seção 2), de modo que `docker compose up` suba a API e o banco e `npm test` passe sem credenciais.

## Scope

Work ONLY on:

- raiz: npm workspaces, `docker-compose.yml`, `.env.example`, `.gitignore`, ESLint, Prettier, `tsconfig` base, `LICENSE` (MIT)
- `apps/api`: NestJS, Prisma (schema inicial, migração e seed de vendedores e produtos), validação da configuração
- `packages/shared`: tipo de dinheiro em centavos e regras de arredondamento
- `apps/api/src/payments/gateway.port.ts` e `apps/api/src/payments/gateways/fake`
- `apps/web`: só o esqueleto do Next.js (as telas são da 001-06)

## Constraints

- Node.js 24, TypeScript `strict`, valores em centavos.
- `.env` no `.gitignore` antes do primeiro commit; `.env.example` sem segredo.
- O domínio não importa nada de `gateways/*`, só a porta.
- Gateway falso determinístico (cartões de teste por cenário), persistido no banco, com eventos de webhook assinados com HMAC.

## Acceptance Criteria

- `docker compose up` sobe API e PostgreSQL com o seed.
- Testes unitários do dinheiro (soma, divisão, arredondamento) e dos cenários do gateway falso passam.
- A API falha na subida, com mensagem clara, quando falta uma variável obrigatória.
