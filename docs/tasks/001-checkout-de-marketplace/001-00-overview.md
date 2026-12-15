# Overview — Checkout de Marketplace com Split

## Objetivo

Checkout de marketplace com split, escrito do zero, com demonstração no ar
(gateway falso) e adaptador para o sandbox do Asaas. Deriva de
`docs/specs/001-checkout-de-marketplace.md`. Este overview registra as
decisões, as descobertas e a validação de cada task.

## Checklist

- [x] 001-01 Base do monorepo, porta de gateway e gateway falso (`cb4cbfd`, 2026-11-09)
- [x] 001-02 Pedido com split, captura após aceite, recusa e prazo (`3319250`, 2026-11-09)
- [x] 001-03 Estornos e webhooks idempotentes (`a7ef8eb`, 2026-11-10)
- [x] 001-04 Carrinho, frete e cupom no split (`6d97300`, 2026-11-23)
- [x] 001-05 Repasse aos vendedores (`5b5b9cf`, 2026-11-23)
- [x] 001-06 Checkout no navegador e painel do vendedor (`a46a06f`, `55fe722`, 2026-11-23)
- [x] 001-07 Adaptador Asaas e validação no sandbox (`2408071`, 2026-12-15)
- [x] 001-08 README, ADRs, CI e demonstração no ar (2026-12-15)

## Decisões

- Repositório público com licença MIT; código, identificadores e commits
  em inglês, README e documentação em PT-BR.
- Stack: NestJS, PostgreSQL e Prisma na API; Next.js com App Router no
  checkout; npm workspaces com um pacote compartilhado de tipos e dinheiro.
- Hospedagem da demonstração: checkout na Vercel, API no plano gratuito do
  Render e banco no plano gratuito do Neon.
  - Neon em vez de Supabase: o Supabase gratuito pausa o projeto depois de
    uma semana sem uso e só volta com reativação manual; o Neon suspende e
    acorda sozinho.
  - O PostgreSQL gratuito do Render expira em 30 dias, por isso o banco
    fica fora dele.
  - Railway Hobby (pago, sem hibernação) fica como troca se a hibernação do
    Render atrapalhar, sem mudar o código.
- Meios de pagamento por vendedor: cartão para todos; Pix opcional por
  vendedor, oferecido no checkout só quando todos os vendedores do carrinho
  aceitam. A regra é do marketplace e fica no banco, não no provedor.
- Provedor real: Asaas, usado no mercado brasileiro e com o cadastro dos
  vendedores (subcontas) todo pela API.
- Captura e repasse no Asaas: sem captura adiada, a cobrança é feita na
  hora com o split, e cada parte cai na carteira do recebedor; a recusa do
  vendedor vira estorno da parte dele (ADRs 9 e 10).
- Cartão no Asaas: sem tokenização no navegador, os dados são cifrados com
  a chave pública da API e decifrados só em memória para tokenizar. Tira o
  número do cartão de logs e proxies no caminho, mas não reduz o escopo de
  PCI DSS (ADR 11).
- CI local em vez de GitHub Actions (`scripts/ci.mjs`), com gitleaks no
  histórico; Dependabot só para npm.

## Descobertas

### 001-01

- TypeScript fixado em 6.0 (o `typescript-eslint` ainda não aceitava o 7.0)
  e resolução `nodenext`. A API compila para CommonJS.
- Prisma 7 com o gerador `prisma-client` (saída fora do Git), URL do banco
  em `prisma.config.ts`, opcional para o `prisma generate` rodar sem banco,
  e conexão pelo adaptador `@prisma/adapter-pg`.
- NestJS 12 com testes no Vitest; o `unplugin-swc` emite os metadados de
  decorators.
- O PostgreSQL do Compose usa a porta 5433 no host, para não conflitar com
  um PostgreSQL local.
- O gateway falso guarda o estado numa interface com duas versões
  (PostgreSQL, com transação `Serializable`, e memória, para os testes). O
  cenário "tempo esgotado" cria a autorização e só então falha; repetir com
  a mesma chave devolve a autorização em vez de reservar duas vezes.

### 001-02

- Desvio da spec: no gateway falso, o Pix entra inteiro para a plataforma e
  cada vendedor recebe por repasse. Sem reserva, o split teria de ir na
  criação, antes dos aceites, e um estorno parcial depois sairia de todos os
  recebedores, não só de quem recusou. No cartão, o split vai na captura, já
  só com os aceitos.
- A liquidação (captura, cancelamento ou estorno das recusas) acontece na
  última resposta e também pela tarefa periódica, que pega pedidos com todas
  as respostas ainda não liquidados. As chamadas têm chave fixa por pedido,
  então duas liquidações simultâneas não cobram duas vezes.
- A tarefa periódica é `POST /internal/jobs/run`, protegida pelo cabeçalho
  `x-jobs-secret`, e roda também na subida da API.
- O E2E usa `migrate deploy` num banco próprio que precisa terminar em
  `_test`, e cada teste limpa só as tabelas de pedidos e do gateway falso.

### 001-03

- Estorno total (sem corpo), do saldo de um subpedido ou parcial, em
  `POST /orders/:id/refunds` com `Idempotency-Key`. Estorno por item ficou
  fora: o item não tem split próprio.
- O estorno reserva o valor (`pending`) numa transação com a linha do pedido
  travada (`SELECT ... FOR UPDATE`) e só depois chama o gateway, com chave
  fixa. Gateway fora ou sem resposta: o estorno fica reservado e é concluído
  na repetição ou pela tarefa periódica; recusa devolve a reserva. CHECKs no
  banco impedem estornar mais do que cada parte recebeu.
- O split do estorno é proporcional ao saldo ainda não estornado de cada
  parte, então o último estorno zera as duas sem sobrar centavo.
- Webhook: a assinatura é conferida antes de abrir transação, e o registro
  usa `INSERT ... ON CONFLICT DO NOTHING`, então a repetição não aborta a
  transação e uma entrega simultânea espera a primeira.
- O gateway falso entrega os eventos por HTTP, assinados, e retoma pela
  tarefa periódica depois de uma falha. O "simular pagamento" do Pix
  confirma pelo webhook, não direto no domínio.

### 001-04

- Desvio da spec: o desconto bancado pela plataforma vai no máximo até a
  soma das comissões do pedido, repartido na proporção delas, porque a parte
  da plataforma no split não pode ficar negativa. Por isso o cupom de frete
  grátis do seed é da loja (`FRETEIPE`), ao lado de `BEMVINDO10`
  (plataforma, 10% até R$ 30, uma vez por comprador) e `AURORA15` (loja,
  R$ 15).
- O carrinho é calculado no servidor na cotação (`POST /cart/quote`) e de
  novo na criação do pedido. A cotação guarda o hash dos itens e do CEP e
  vale 15 minutos; o pedido responde 409 (`quote_expired`, `quote_mismatch`
  ou `quote_changed`) em vez de cobrar um valor diferente do mostrado.
- Frete por tabela de região de destino e peso (3 regiões, 3 faixas de
  peso, duas modalidades), um pacote por vendedor e frete grátis a partir de
  um valor por vendedor. O CEP não é gravado no pedido.
- O uso do cupom é reservado com `UPDATE coupons SET used_count =
used_count + 1 WHERE ... used_count < max_uses`: a trava da linha faz o
  segundo pedido esperar e reavaliar a condição. Cupom esgotado desfaz o
  pedido inteiro (422 `coupon_exhausted`). CHECK no banco: `used_count`
  entre 0 e `max_uses`.

### 001-05

- O repasse de cada subpedido aceito é pedido em
  `POST /sub-orders/:id/payout` com `Idempotency-Key`, calculado numa
  transação com a mesma trava dos estornos, então os dois nunca se cruzam.
- Liberação no que vier por último entre entrega mais 7 dias e cobrança
  mais o prazo do vendedor (D+15; D+30 no sebo do seed, para mostrar que é
  por vendedor).
- O webhook da transferência pode chegar antes de a API gravar o id dela;
  em vez de responder erro, o resultado fica guardado e é aplicado na
  transação que grava o id.
- Depois de pedido o repasse, a parte do vendedor naquele subpedido não pode
  mais ser estornada pela plataforma (409).
- Transferência recusada deixa o repasse `failed`; um novo pedido abre outra
  tentativa com outra chave.

### 001-06

- A API libera CORS só para as origens de `WEB_ORIGINS`.
- Webhooks processados e duplicados viram eventos do pedido, gravados na
  mesma transação, e aparecem na linha do tempo.
- O cartão é tokenizado no navegador por uma interface (`CardTokenizer`),
  com uma versão falsa para a demonstração. A chave de idempotência do
  pedido só muda depois de uma resposta, então uma falha de rede repete o
  mesmo pedido.
- Next 16 com Cache Components: `useParams`, `useSearchParams` e
  `usePathname` exigem `Suspense`. A tela de espera (`ApiGate`) fica em cada
  página, não no layout.
- O E2E do web sobe a própria API com um banco de teste e o `next dev` numa
  pasta de build própria, em desktop e Pixel 7.
- Em aberto: um E2E de estorno falhou uma vez em cerca de 20 rodadas, sem
  repetir depois.

### 001-07

- Cartão aprovado fica `CONFIRMED` na hora; os cartões recusados de teste
  já falham na tokenização. Estorno parcial do cartão logo depois da
  cobrança pode ser recusado por alguns minutos, e logo após o Pix pago o
  estorno pede para tentar de novo: o adaptador trata as duas recusas como
  indisponibilidade e o estorno é refeito depois.
- O QR Code Pix exige chave Pix cadastrada na conta; o split precisa ser
  habilitado no painel; sem a validação de saque, o estorno Pix fica
  aguardando autorização manual (ADR 13).
- O webhook usa um token no cabeçalho, sem assinatura HMAC, e o `id` do
  evento é estável nas reentregas.
- O envelope do cartão cifrado (RSA 2048) tem cerca de 360 caracteres; o
  limite do `cardToken` no pedido subiu para 512, com teste.
- O `docker compose` interpola o `$` da chave do Asaas no `.env` da raiz e
  a mostra nos avisos: o banco sobe com `--env-file /dev/null` e o
  `.env.example` orienta aspas simples.

### 001-08

- Com Cache Components, uma rota GET que não lê nada da requisição é
  pré-renderizada: a rota do cron chama `connection()`, e um `postbuild`
  falha se ela aparecer no manifesto como estática.
- O Render não recusa a conexão enquanto acorda a API: segura a requisição
  por cerca de 1 minuto. A tela de espera passou a aparecer a partir de 3 s
  de espera, não só em erro.
- A cadeia de proxies em produção é visitante, Cloudflare e balanceador do
  Render, com a conexão vindo de `::1`: o Express confia em 3 saltos
  (`TRUST_PROXY_HOPS=3`) para o limite por IP usar o IP do visitante.
- O build da imagem não pode depender de `.env`: o `.dockerignore` exclui
  os arquivos de ambiente e o `ci:full` monta a imagem.
- Uma cópia limpa precisa compilar o pacote compartilhado antes de lint,
  tipos e testes (`prelint`, `pretypecheck`, `pretest`).
- "Meus pedidos" guarda no navegador os ids dos pedidos feitos ou abertos
  nele; uma listagem na API mostraria os pedidos de todos os visitantes.

## Validação

- 001-01: lint, tipos, testes (shared: 20; API: 22), build e formatação;
  `docker compose up --build` subiu banco e API com migração e seed; sem a
  variável do segredo do webhook, a API não sobe e a mensagem cita a
  variável.
- 001-02: E2E da API com 21 testes (aceite total, parcial e nenhum, prazo
  vencido, idempotência repetida e simultânea, cartão recusado, tempo
  esgotado, gateway indisponível, aceites simultâneos, gateway de origem,
  Pix). Pelo Docker: dois vendedores, um aceite e uma recusa, captura de
  R$ 89,90 de R$ 159,90.
- 001-03: E2E da API com 37 testes, 3 rodadas seguidas sem falha (estorno
  parcial e total, mesma chave repetida e simultânea, acima do capturado,
  estornos concorrentes, Pix pago por webhook, webhook duplicado,
  simultâneo, com assinatura inválida e atrasado).
- 001-04: 18 unitários novos (incluindo a soma das partes igual ao total
  com os dois tipos de quem banca) e E2E da API com 50 testes, 3 rodadas
  seguidas sem falha (dois pedidos simultâneos com o último uso do cupom: só
  um passa e o outro não deixa pedido no banco).
- 001-05: E2E da API com 64 testes, 3 rodadas seguidas sem falha
  (confirmação pelo webhook, pedido repetido com a mesma chave ao mesmo
  tempo, webhook duplicado e antecipado, regras de liberação, estorno
  bloqueado depois do repasse, nova tentativa após recusa).
- 001-06: E2E da API com 66 testes e do checkout com 14 (desktop e mobile:
  cartão aprovado sem dados do cartão na requisição, recusado, cupom
  inválido e válido, troca de frete, Pix simulado, Pix indisponível,
  aceite e recusa); capturas em claro e escuro, desktop e mobile.
- 001-07: testes da API com 14 do contrato do Asaas (3 cenários gravados no
  sandbox) e E2E da API com 78. Roteiro no sandbox: Pix pago pelo webhook,
  recusa de um vendedor com o estorno da parte dele aprovado pela validação
  de saque, webhook repetido ignorado, cartão aprovado cobrado na hora com
  split, cartão recusado, recusa com estorno parcial do cartão e cartão
  cifrado no navegador aceito pela API.
- 001-08:
  - `npm run ci:full` verde (E2E da API: 85; do checkout: 26, desktop e
    mobile); gitleaks sem achados no histórico (3 falsos positivos
    conferidos em `.gitleaksignore`).
  - Cópia limpa sem nenhum `.env`: `npm run ci` passou.
  - Demonstração no ar (Vercel, Render e Neon): compra com cartão de dois
    vendedores, uma loja aceitando e outra recusando (R$ 104,80 cobrados);
    Pix pago pelo webhook simulado; cron da limpeza com 401 sem o segredo;
    limite por IP com 429 exatamente no 11º pedido e prefixo forjado no
    `X-Forwarded-For` bloqueado.
  - Conferência visual de vitrine, checkout, pedido, "Meus pedidos" e
    painel em desktop e mobile, claro e escuro, sem erros no console.
  - Tela de espera com a API hibernada, depois de 21 minutos sem acesso:
    "Acordando a demonstração" em desktop e mobile, claro e escuro, e a
    vitrine carregou sozinha em cerca de 63 s, sem erros no console.
