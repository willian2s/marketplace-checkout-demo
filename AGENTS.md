# Guia para agentes

Checkout de marketplace com split de pagamento, projeto público de
demonstração. Monorepo npm com três workspaces:

- `apps/api` (`@checkout-demo/api`): NestJS, Prisma 7 e PostgreSQL.
  - `src/modules/`: um módulo por domínio (carrinho, catálogo, cupons,
    pedidos, estornos, repasses, webhooks, tarefas periódicas e rotas só de
    demonstração em `demo/`).
  - `src/payments/`: a porta `PaymentGateway` (`gateway.port.ts`), o
    registro de gateways e os adaptadores `fake/` e `asaas/`.
  - `test/`: unitários (Vitest); `test-e2e/`: E2E com PostgreSQL real.
  - `scripts/`: scripts do sandbox do Asaas (`asaas:*`).
- `apps/web` (`@checkout-demo/web`): checkout, pedido e painel do vendedor
  em Next.js (App Router). Leia `apps/web/AGENTS.md` antes de mexer no web:
  a versão do Next tem mudanças em relação ao que você conhece.
- `packages/shared` (`@checkout-demo/shared`): dinheiro em centavos,
  cartões de teste e envelope do cartão cifrado, usados pela API e pelo web.
- `docs/specs/` e `docs/tasks/`: specs numeradas (`NNN-nome.md`) e uma
  pasta por spec com `NNN-00-overview.md` e uma tarefa por arquivo
  (`NNN-01-...`). Conclusões, decisões, descobertas e validação ficam só no
  overview; os arquivos das tarefas não mudam depois de escritos.
- `docs/adr/`: decisões de arquitetura. Uma decisão nova ou que mude uma
  antiga ganha um ADR curto (contexto, decisão, consequências) e entra no
  índice.

## Comandos

Node.js 24 (`.nvmrc`) e npm 11. Sem credenciais: tudo roda no gateway falso.

- `docker compose --env-file /dev/null up -d db`: só o PostgreSQL (porta
  5433). O `--env-file /dev/null` evita que o compose leia o `.env` da raiz
  e imprima a chave do Asaas nos avisos (o `$` dela vira interpolação).
- `npm run db:migrate -w @checkout-demo/api` e
  `npm run db:seed -w @checkout-demo/api`.
- `npm run dev -w @checkout-demo/api` / `npm run dev -w @checkout-demo/web`.
- `npm run ci`: lint, tipos, formatação, testes, build e gitleaks no
  histórico. `npm run ci:full`: o mesmo, a imagem Docker da API e os E2E.

A imagem da API nunca leva `.env` (`.dockerignore`) e não pode depender de
variável de ambiente no build: o Render monta a partir do Git.

Deploy da demonstração: `render.yaml` (API no Render) e
`apps/web/vercel.json` (checkout e cron da limpeza diária na Vercel), com o
passo a passo no README. Rotas que precisam rodar a cada requisição entram
em `apps/web/scripts/check-dynamic-routes.mjs`, que falha o build se alguma
for pré-renderizada (com Cache Components, um `GET` que não lê a requisição
vira estático).

O CI é local (não há GitHub Actions). Rode `npm run ci:full` antes de cada
push e registre o resultado no commit ou no PR.

## Regras do domínio

- Dinheiro sempre em `Cents` (inteiros), com as funções de
  `packages/shared/src/money.ts`. Nunca `number` com casas decimais; reais
  só na borda do adaptador que usa reais.
- O total e o split são calculados no servidor (`modules/cart/pricing.ts`);
  o cliente nunca manda preço.
- Transições de status ficam na máquina de estados
  (`modules/orders/order-status.ts`) e cada troca é um
  `UPDATE ... WHERE status = <anterior>`, para tarefas e webhooks
  concorrentes serem seguros.
- O domínio só conhece a porta de gateway. Decida pelo que a porta declara
  (`capabilities.deferredCapture`, `capabilities.nativeSplit`), nunca pelo
  nome do gateway. Operações de um pedido usam o gateway de origem
  (`forOrigin`).
- Toda operação que cobra, estorna ou transfere é idempotente: chave de
  idempotência na requisição e, no provedor, chave fixa derivada da
  operação (`order:<id>:charge`).

## Segurança

- Dados do cartão nunca entram em log, banco ou mensagem de erro. Com o
  Asaas, o cartão chega cifrado e só é decifrado em memória.
- Webhooks: verificar a autenticidade antes de tocar no banco, comparar
  segredos em tempo constante e registrar só tipo e id do evento.
- Nunca commitar `.env`, chaves ou tokens. O Asaas é só sandbox: a chave
  precisa começar com `$aact_hmlg_`. Ao rodar scripts do sandbox, não
  imprima chaves nem respostas com `accessToken`/`apiKey` (a criação de
  subconta devolve a chave dela).
- Gravações de contrato (`test/payments/asaas/fixtures/`) passam pelo
  `redact`: sem CPF, e-mail, telefone, cartão ou token.

## Estilo

- TypeScript estrito, 2 espaços, Prettier e ESLint como fonte da verdade.
- Identificadores em inglês; comentários, mensagens ao usuário e docs em
  português do Brasil, com acentuação correta.
- Testes acompanham cada mudança de comportamento, com teste de regressão
  para bug corrigido. Sem `.only` nem arquivo temporário esquecido.
- Commits no padrão Conventional Commits (`feat:`, `fix:`, `docs:`,
  `test:`, `ci:`, `chore:`), com escopo opcional (`feat(payments): ...`).
