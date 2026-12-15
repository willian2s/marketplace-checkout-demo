# Checkout de marketplace com split

Checkout de marketplace com vários vendedores num único pagamento: frete por
vendedor, cupom, cartão ou Pix, split entre plataforma e vendedores, captura
só depois que cada vendedor aceita, estornos, webhooks idempotentes e
repasse. API em NestJS com PostgreSQL, checkout em Next.js, gateway falso
para rodar sem credenciais e adaptador para o sandbox do Asaas.

**Demonstração:** [checkout-demo.mwconsulting.dev.br](https://checkout-demo.mwconsulting.dev.br). Nenhum pagamento é real; os pedidos são apagados todo dia. A primeira visita depois de um tempo parado leva cerca de 1 minuto, enquanto a API acorda.

## O problema

Num marketplace, o comprador paga uma vez, mas o dinheiro é de várias
pessoas. Cada vendedor confirma se tem o produto, envia o próprio pacote e
recebe a parte dele, menos a comissão. No meio do caminho aparecem as
perguntas que costumam virar bug em produção:

- quando cobrar, se um vendedor pode recusar o pedido depois do pagamento;
- como dividir frete e desconto sem que alguém fique com valor negativo, e
  sem perder um centavo no arredondamento;
- como não cobrar nem estornar duas vezes quando a rede falha ou o provedor
  reenvia o mesmo webhook;
- como trocar de provedor de pagamento sem reescrever o domínio.

Este repositório responde a essas perguntas com código testado. As decisões
estão em [`docs/adr/`](docs/adr/README.md).

## Do carrinho ao repasse

Fluxo com captura adiada (gateway falso): o valor fica reservado no cartão e
só é cobrado depois que todos os vendedores respondem.

```mermaid
sequenceDiagram
    actor C as Comprador
    participant W as Checkout (Next.js)
    participant A as API (NestJS)
    participant G as Gateway
    actor V as Vendedores

    C->>W: Carrinho, CEP, frete e cupom
    W->>A: POST /cart/quote
    A-->>W: Total e divisão por vendedor (calculados no servidor)
    W->>W: Tokeniza o cartão no navegador
    W->>A: POST /orders (Idempotency-Key)
    A->>G: Autoriza o total, sem capturar
    A-->>W: Pedido "valor reservado", um subpedido por vendedor
    V->>A: Aceita ou recusa o seu subpedido
    A->>G: Captura só os aceitos, com o split recalculado
    G-->>A: Webhook (autenticado e deduplicado)
    A->>A: Pedido liquidado
    V->>A: Pede o repasse depois do prazo de liberação
    A->>G: Transfere a parte do vendedor
    G-->>A: Webhook de repasse concluído
```

No Asaas, que não reserva valor no cartão, o cartão é cobrado na hora já com
o split de cada vendedor, a recusa vira estorno da parte dele e o vendedor
recebe pelo próprio split, sem repasse separado
([ADR 9](docs/adr/0009-cobranca-imediata-sem-captura-adiada.md) e
[ADR 10](docs/adr/0010-split-nativo-no-repasse.md)).

## O split de um pedido de exemplo

Camiseta de R$ 89,90 do Ateliê Aurora (comissão de 12%) e caneca de R$ 64,90
da Casa Ipê (comissão de 15%), frete econômico de R$ 14,90 para cada pacote e
o cupom `BEMVINDO10` (10% nos produtos, bancado pela plataforma):

|                                            | Ateliê Aurora |     Casa Ipê |         Total |
| ------------------------------------------ | ------------: | -----------: | ------------: |
| Produtos                                   |      R$ 89,90 |     R$ 64,90 |     R$ 154,80 |
| Frete                                      |      R$ 14,90 |     R$ 14,90 |      R$ 29,80 |
| Desconto do cupom                          |      −R$ 8,14 |     −R$ 7,34 |     −R$ 15,48 |
| **Comprador paga**                         |  **R$ 96,66** | **R$ 72,46** | **R$ 169,12** |
| Comissão (sobre os produtos)               |      R$ 10,79 |      R$ 9,74 |      R$ 20,53 |
| **Plataforma** (comissão − cupom)          |   **R$ 2,65** |  **R$ 2,40** |   **R$ 5,05** |
| **Vendedor** (produtos − comissão + frete) |  **R$ 94,01** | **R$ 70,06** | **R$ 164,07** |

- A parte do vendedor é arredondada para baixo e o centavo que sobra fica
  com a plataforma (R$ 64,90 × 85% = R$ 55,165 → R$ 55,16 para a Casa Ipê).
- O desconto da plataforma é repartido entre os pacotes na proporção das
  comissões, pelo método do maior resto, e nunca passa da soma delas.
- Plataforma + vendedores = R$ 169,12, o total cobrado. As regras estão em
  [ADR 2](docs/adr/0002-valores-em-centavos.md) e
  [ADR 4](docs/adr/0004-split-com-frete-e-cupom.md).

## Rodar localmente

Requer Node.js 24, npm 11 e Docker. Sem nenhuma credencial: tudo roda no
gateway falso.

```bash
docker compose up --build   # API em http://localhost:3001 e PostgreSQL na porta 5433
```

Para desenvolver fora do Docker:

```bash
npm install
cp .env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
docker compose up -d db
npm run db:migrate -w @checkout-demo/api
npm run db:seed -w @checkout-demo/api
npm run dev -w @checkout-demo/api   # http://localhost:3001
npm run dev -w @checkout-demo/web   # http://localhost:3000
```

No checkout, os cartões de teste ficam listados no formulário (aprovado,
recusado, erro temporário e tempo esgotado), e o Pix tem um botão "Simular
pagamento". O painel do vendedor (`/vendedor`) aceita ou recusa os
subpedidos, e a página do pedido mostra a linha do tempo dos eventos.

### Organização

- `apps/api`: API NestJS com Prisma 7 e PostgreSQL, organizada por domínio
  (`src/modules/`: carrinho, cupons, pedidos, estornos, repasses, webhooks e
  tarefas periódicas) e pagamentos (`src/payments/`: a porta e os
  adaptadores falso e Asaas).
- `apps/web`: checkout, acompanhamento do pedido e painel do vendedor em
  Next.js.
- `packages/shared`: dinheiro em centavos, cartões de teste e o envelope do
  cartão cifrado, usados pelos dois lados.
- `docs/specs/` e `docs/tasks/`: a especificação do projeto e as tarefas
  em que ela foi dividida, com as decisões, descobertas e validação de cada
  uma no overview.
- `docs/adr/`: decisões de arquitetura.

## Verificações

O CI roda na máquina, sem GitHub Actions, e não precisa de credenciais
(tudo no gateway falso):

```bash
npm run ci        # lint, tipos, formatação, testes, build e gitleaks no histórico
npm run ci:full   # o de cima, a imagem da API e os E2E (sobe o PostgreSQL)
```

O `ci:full` sobe o banco com `docker compose` e cria sozinho o banco
`checkout_test` dos E2E. O gitleaks usa o binário local, se houver, ou a
imagem oficial no Docker; falsos positivos conferidos ficam em
`.gitleaksignore`. Rode o `ci:full` antes de cada push. Os E2E do checkout usam as
portas 3100 e 3101; se estiverem ocupadas, troque com `WEB_E2E_PORT` e
`WEB_E2E_API_PORT`.

O Dependabot (`.github/dependabot.yml`) abre, uma vez por mês, PRs de
atualização do npm: versões menores e correções juntas, versões maiores
uma por PR. Como não há CI no GitHub, rode o `ci:full` no branch do PR
antes de juntar.

## Sandbox do Asaas

Sem credenciais, tudo roda no gateway falso. Para usar o sandbox do Asaas, que
cobra o cartão na hora com split nativo e paga cada vendedor direto na
carteira dele:

1. Crie uma conta em [sandbox.asaas.com](https://sandbox.asaas.com), de
   preferência só para esta demonstração (webhooks e validação de saque valem
   para a conta inteira). No painel: habilite o split em Integrações >
   Segurança, cadastre uma chave Pix (sem ela o QR Code não é gerado) e gere
   a chave da API.
2. Preencha as variáveis `ASAAS_*` de `apps/api/.env` (veja `.env.example`) e
   crie as subcontas dos vendedores, que guardam a carteira de cada um:

   ```bash
   npm run asaas:sellers -w @checkout-demo/api
   ```

3. Exponha a API com um túnel HTTPS (`ngrok http 3001` ou
   `cloudflared tunnel --url http://localhost:3001`) e aponte o webhook:

   ```bash
   npm run asaas:webhook -w @checkout-demo/api -- https://<túnel>/webhooks/asaas
   ```

4. Para o estorno Pix sair sem o token SMS, ative em Integrações > Segurança a
   "Validação de saque via Webhook" com a URL
   `https://<túnel>/webhooks/asaas/withdrawal-validation`, o mesmo
   `ASAAS_WEBHOOK_TOKEN` e só a opção "estornos Pix". A API aprova apenas
   estornos que ela mesma pediu.
5. Suba a API com `PAYMENT_GATEWAY=asaas`. No checkout, use os cartões de
   teste listados no formulário; no Pix, "Simular pagamento" confirma a
   cobrança no sandbox e o pedido muda quando o webhook chega.

Os testes de contrato (`test/payments/asaas-gateway.test.ts`) rodam sem rede,
com respostas gravadas do sandbox e sem dados pessoais. Para regravar:
`npm run asaas:record -w @checkout-demo/api`.

## Demonstração no ar

A demonstração pública usa só o gateway falso: checkout na Vercel, API no
plano gratuito do Render (`render.yaml`) e banco no plano gratuito do Neon.

1. **Neon:** crie um projeto na região AWS us-east-1 (a mesma da API) e
   copie a connection string **direta**, sem `-pooler` no host, com
   `?sslmode=require`. As migrações do Prisma não passam pelo pool.
2. **Render:** New > Blueprint, escolha este repositório e informe
   `DATABASE_URL` (a do Neon) e `WEB_ORIGINS` (a URL do checkout na Vercel;
   se ainda não existir, preencha depois). O Blueprint gera
   `FAKE_GATEWAY_WEBHOOK_SECRET` e `JOBS_SECRET` e liga a limpeza diária
   (`DEMO_CLEANUP_ENABLED`). A imagem aplica as migrações e o seed antes de
   subir.
3. **Vercel:** importe o repositório com Root Directory `apps/web` (o
   `apps/web/vercel.json` já traz o comando de build do monorepo e o cron) e
   defina:
   - `NEXT_PUBLIC_API_URL`: a URL da API no Render;
   - `CRON_SECRET`: um valor aleatório (`openssl rand -base64 32`);
   - `JOBS_SECRET`: o mesmo gerado pelo Render.
4. Volte ao Render e confira `WEB_ORIGINS` com o domínio final da Vercel.

A API hiberna depois de 15 minutos sem requisição e leva cerca de 1 minuto
para acordar; o checkout mostra "Acordando a demonstração" enquanto isso.
Uma vez por dia (entre 3h e 4h no horário de Brasília), o cron da Vercel
chama `/api/cron/cleanup`, que acorda a API e apaga os pedidos, zera o uso
dos cupons e reaplica o catálogo. A API limita as requisições por IP (10 pedidos,
60 outras escritas e 300 leituras por minuto) e responde 429 com
`Retry-After` acima disso.

Os planos gratuitos cobrem a demonstração com folga (conferidos em
15/12/2026): o Render dá 750 horas de instância por mês e não conta o
tempo hibernado; o Neon suspende o banco depois de 5 minutos parado e
oferece 100 CU-horas, 1 GB de armazenamento e 5 GB de tráfego por mês; a
Vercel Hobby aceita cron de no máximo uma vez por dia, com precisão de uma
hora, e funções de até 300 s.

## Origem do código

Todo o código deste repositório foi escrito do zero para esta demonstração,
a partir de uma especificação própria. Nada foi copiado de projetos de
clientes ou de empregadores, e os vendedores, produtos e dados são
fictícios.

## Licença

MIT. Feito por [Willian Silva](https://www.mwconsulting.dev.br/?utm_source=github&utm_medium=referral&utm_campaign=marketplace-checkout-demo&utm_content=readme), da
MWConsulting. Precisa de um checkout, de split de pagamento ou de uma
integração com gateway? Veja o
[diagnóstico gratuito](https://www.mwconsulting.dev.br/diagnostico?utm_source=github&utm_medium=referral&utm_campaign=marketplace-checkout-demo&utm_content=readme).
