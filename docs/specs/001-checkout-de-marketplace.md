# Spec 001 — Checkout de Marketplace com Split

Status: concluída em 2026-12-15.

Tasks: `docs/tasks/001-checkout-de-marketplace/` (overview com decisões,
descobertas e validação). Decisões de arquitetura: `docs/adr/`.

Esta spec descreve o projeto como foi construído. Onde a implementação
desviou do plano, o desvio está na seção da regra e no ADR correspondente.

## Objetivo

Um projeto escrito do zero, com demonstração no ar, que mostra como
resolver os problemas de pagamento de um marketplace:

- checkout com carrinho de vários vendedores, frete por vendedor e cupom,
  utilizável no navegador sem credenciais;
- divisão do valor entre plataforma e vendedores (split), incluindo frete e
  desconto do cupom;
- valor retido até o aceite do vendedor: reserva no cartão e captura só
  depois do aceite, com cancelamento na recusa ou no prazo; num provedor sem
  captura adiada, cobrança na hora com o split e estorno da parte recusada;
- estorno total ou parcial;
- webhooks recebidos sem processar o mesmo evento duas vezes;
- dados do cartão protegidos desde o navegador.

## Escopo

### 1. Base do projeto

- Monorepo com npm workspaces: `apps/api` (NestJS), `apps/web` (Next.js) e
  `packages/shared` (tipos e regras de dinheiro usados pelos dois).
- Node.js 24, TypeScript `strict`, Prisma com PostgreSQL, Docker Compose,
  ESLint e Prettier.
- Módulos da API: `catalog`, `cart`, `shipping`, `coupons`, `orders`,
  `payments`, `payouts`, `webhooks`; a porta em
  `src/payments/gateway.port.ts` e os gateways em
  `src/payments/gateways/{fake,asaas}`.
- Valores em centavos inteiros; arredondamento do split num lugar só, com a
  sobra para a plataforma (ADR 2).
- Configuração validada na subida (falha cedo se faltar variável);
  `.env.example` só com nomes e valores de exemplo, sem segredo.

### 2. Porta de gateway e gateway falso

- Porta com as operações que o domínio usa: criar recebedor, autorizar
  cartão a partir de um token, criar cobrança Pix, capturar (total ou
  parcial, com split), cancelar autorização, estornar (total ou parcial),
  transferir para recebedor e ler o evento de um webhook (autenticidade e
  normalização). A porta também declara as capacidades do provedor: captura
  adiada e split nativo (ADR 3).
- O domínio só conhece a porta e tipos próprios, nunca o formato do
  provedor.
- Gateway falso persistido no banco, determinístico, com cenários escolhidos
  por cartões de teste (aprovado, recusado, erro temporário, tempo esgotado),
  Pix confirmado por "simular pagamento" e webhooks assinados com HMAC.
- Cada pedido guarda o gateway que o processou. Captura, cancelamento,
  estorno e repasse usam sempre o gateway de origem; o gateway dos pedidos
  novos vem da configuração.

### 3. Carrinho, frete e cupom

- Catálogo de demonstração com 3 vendedores fictícios, cada um com CEP de
  origem e produtos com preço e peso.
- Carrinho com itens de mais de um vendedor; o total é sempre recalculado no
  servidor (o navegador nunca manda preço).
- Frete por vendedor (cada um envia o seu pacote), por tabela de faixa de
  CEP de destino e peso, com modalidades econômica e expressa, prazo em dias
  úteis e frete grátis acima de um valor por vendedor. A cotação vale 15
  minutos e o pedido é recusado se o valor mudou desde a cotação.
- Cupom percentual com teto, valor fixo ou frete grátis; validade, valor
  mínimo, limite total e por comprador (e-mail guardado como hash); bancado
  pela plataforma ou por um vendedor (cupom de loja, só para os itens dele).
- Uso do cupom reservado na criação do pedido com contagem atômica no banco,
  confirmado no pagamento e devolvido em cancelamento, recusa total ou
  expiração (ADR 5).
- Split por subpedido: vendedor = produtos − comissão + frete − desconto do
  cupom da loja; plataforma = comissão − desconto do cupom da plataforma.
  Desvio do plano: o desconto bancado pela plataforma vai no máximo até a
  soma das comissões do pedido, porque a parte dela no split não pode ficar
  negativa (ADR 4).

### 4. Pedido com split e captura após aceite

- Um pedido gera um subpedido por vendedor; um único pagamento cobre todos.
- Máquina de estados explícita, com as transições permitidas num lugar só;
  transição inválida é erro, e eventos atrasados não fazem o pedido voltar
  de estado.
- Cartão com reserva: cada vendedor aceita ou recusa o seu subpedido; quando
  todos respondem, a captura é parcial, só dos aceitos, com o split
  recalculado, e o restante é liberado. Recusa total cancela a reserva
  (ADR 1).
- Prazo de aceite configurável; uma tarefa periódica trata os pedidos
  vencidos (sem resposta conta como recusa). A tarefa é idempotente e segura
  com mais de uma instância (ADR 7).
- Pix: sem reserva; o pedido é pago na confirmação (webhook), o aceite não
  captura nada e a recusa vira estorno da parte do vendedor. Desvio do plano:
  no gateway falso o Pix entra inteiro para a plataforma e cada vendedor
  recebe por repasse, para a recusa estornar só a parte de quem recusou.
- Provedor sem captura adiada (Asaas): o cartão é cobrado na hora, já com o
  split, como o Pix; a recusa vira estorno parcial da parte do vendedor
  (ADR 9).

### 5. Estornos

- Estorno total, do saldo de um subpedido ou parcial de um subpedido, com a
  soma nunca maior que o capturado, verificada em transação e por CHECKs no
  banco; o split do estorno é proporcional ao saldo de cada parte.
- Chave de idempotência por requisição: repetir a chamada não estorna duas
  vezes; a mesma chave com outros dados é recusada.
- Estorno por item ficou fora: o item não tem split próprio.

### 6. Webhooks idempotentes

- Endpoint por gateway (`POST /webhooks/:gateway`), com a autenticidade
  verificada antes de qualquer processamento (HMAC no gateway falso; token
  comparado em tempo constante no Asaas).
- Deduplicação pelo id do evento (chave única por gateway e evento), com o
  registro e o efeito no pedido na mesma transação (ADR 6).
- Resposta rápida e logs sem dados pessoais nem payload completo.

### 7. Repasse aos vendedores

- Repasse da parte de cada vendedor (com a comissão descontada e os
  estornos abatidos), confirmado por webhook e protegido contra pagamento em
  dobro por chave de idempotência e pelos estados `transfer_requested` →
  `transferred` ou `failed`.
- Liberação no que vier por último entre a entrega mais 7 dias e a cobrança
  mais o prazo do vendedor.
- No Asaas, o split da própria cobrança faz o repasse: a parte de cada
  vendedor cai na subconta dele, sem transferência separada (ADR 10).
- Pix opcional por vendedor; o checkout só oferece Pix quando todos os
  vendedores do carrinho aceitam.

### 8. Checkout no navegador

- Next.js com App Router, em PT-BR, responsivo, claro e escuro, WCAG AA, sem
  biblioteca de componentes.
- Telas:
  - vitrine com filtro por loja e carrinho;
  - checkout em uma página: e-mail, CEP com endereço por tabela local,
    frete por vendedor, cupom e resumo com a divisão por vendedor;
  - pagamento com cartão (cartões de teste na tela) ou Pix (QR Code e copia
    e cola, com a tela atualizada quando o pagamento é confirmado);
  - acompanhamento do pedido, com as etapas, o estado de cada subpedido e a
    linha do tempo de eventos (autorização, aceite, captura, webhooks
    recebidos e ignorados);
  - "Meus pedidos": os pedidos feitos ou abertos neste navegador, guardados
    no próprio navegador (não há login nem listagem de pedidos na API);
  - painel do vendedor, sem login, com uma aba por loja: aceitar, recusar,
    informar envio, simular entrega e pedir o repasse.
- Cartão tokenizado no navegador; a requisição do pedido nunca leva número
  nem CVV (ADR 8). No Asaas, que só tokeniza pelo servidor, o navegador
  cifra os dados com a chave pública da API e a API os decifra só em memória
  para tokenizar (ADR 11).
- Faixa fixa "Demonstração. Nenhum pagamento é real." com links para o
  repositório e para o site, e aviso para não usar dados reais.

### 9. Adaptador Asaas

- Implementa a porta com a API do Asaas (sandbox): subconta por vendedor,
  cobrança no cartão e no Pix com split na criação, estorno total e parcial
  com o split do estorno, consulta da cobrança e leitura de webhooks pelo
  token.
- Idempotência sem chave do provedor: cada chamada leva uma referência
  externa derivada da operação, consultada antes de repetir (ADR 12).
- Estorno Pix depende da validação de saque configurada na conta (ADR 13).
- Teste de contrato com respostas gravadas, sem rede.
- Roteiro manual do sandbox no README.

### 10. Demonstração no ar

- Só com o gateway falso, sem credenciais do Asaas.
- Checkout na Vercel, API no plano gratuito do Render (`render.yaml`) e
  PostgreSQL no plano gratuito do Neon.
- O Render hiberna a API depois de 15 minutos sem requisição e segura a
  primeira requisição por cerca de 1 minuto: o checkout mostra "Acordando a
  demonstração" a partir de 3 segundos de espera.
- Limpeza diária por cron da Vercel: apaga os pedidos, zera o uso dos
  cupons e reaplica o catálogo.
- Limite de requisições por IP (pedidos, outras escritas e leituras por
  minuto), com 429 e `Retry-After`.

### 11. Documentação e verificações

- README em PT-BR: o problema, link da demonstração, diagrama de sequência,
  tabela do split de um pedido de exemplo, como rodar e testar sem
  credenciais, roteiro do sandbox, origem do código e passo a passo do
  deploy.
- ADRs em `docs/adr/`.
- CI local (`npm run ci` e `npm run ci:full`): lint, tipos, formatação,
  testes, build, gitleaks no histórico, imagem da API e E2E da API e do
  checkout. Sem GitHub Actions; Dependabot para npm.
- Licença MIT.

## Fora de Escopo

- Transportadora real, etiqueta e rastreamento: o frete é simulado por
  tabela.
- Login de comprador e de vendedor, área administrativa de produtos e
  cupons (vêm do seed).
- Parcelamento com juros, antifraude, 3DS, boleto, carteiras digitais e
  conciliação financeira.
- Um segundo provedor real: a troca de gateway é mostrada pela porta e pelo
  gateway falso.
- Demonstração pública com o Asaas.

## Riscos

- **Estorno depois do recebimento do vendedor:** no Asaas, a parte do
  vendedor cai na carteira dele quando o pagamento é recebido; um estorno
  depois disso sai dessa carteira e pode falhar por falta de saldo.
- **Estorno com taxa:** as taxas do estorno não voltam no Asaas.
- **Sem chave de idempotência no Asaas:** repetir uma chamada depois de um
  tempo esgotado poderia duplicar a cobrança; o adaptador consulta pela
  referência externa antes de repetir, com teste.
- **Dados do cartão no servidor (Asaas):** mesmo cifrados no caminho,
  passam abertos pela memória da API; nunca entram em log nem no banco, com
  teste. Isso não reduz o escopo de PCI DSS, e o ADR 11 diz isso.
- **Abuso da demonstração pública:** só gateway falso, limite por IP,
  limpeza diária e aviso para não usar dados reais.
- **Segredo no histórico:** `.env` ignorado desde o primeiro commit e
  gitleaks no CI.

## Test Plan

- Unitários: máquina de estados, split em centavos com frete e cupom, regras
  de cupom, cotação de frete, limite de estorno, deduplicação de webhook,
  verificação de assinatura e limite por IP.
- Concorrência: dois pedidos com o último uso de um cupom (só um passa); dois
  aceites simultâneos do mesmo subpedido; tarefa de prazo em paralelo.
- E2E da API com o gateway falso e PostgreSQL real: aceite dos dois
  vendedores com captura e split; aceite e recusa com captura parcial; prazo
  vencido; estorno parcial e total; Pix pago por webhook; webhook duplicado,
  inválido e fora de ordem; estorno e repasse repetidos com a mesma chave;
  limpeza diária e limite por IP.
- E2E do checkout (Playwright, desktop e mobile): cartão aprovado e
  recusado, Pix com "simular pagamento", cupom inválido e válido, troca de
  modalidade de frete, aceite e recusa no painel, "Meus pedidos", tela de
  espera e cron da limpeza.
- Adaptador Asaas: teste de contrato com respostas gravadas e roteiro
  manual no sandbox.

## Critérios de Aceite

- `docker compose up` sobe o banco e a API, e uma cópia limpa passa
  `npm test` sem nenhuma credencial.
- No navegador, com o gateway falso, dá para comprar de dois vendedores com
  frete e cupom, pagar com cartão ou Pix, aceitar ou recusar no painel e ver
  a captura, o estorno e o repasse na linha do tempo.
- O split de cada pedido bate com a regra (comissão, frete e cupom), coberto
  por teste e mostrado no resumo.
- O limite de usos do cupom não é ultrapassado com pedidos simultâneos.
- Captura, cancelamento, estorno e repasse usam o gateway de origem do
  pedido, coberto por teste.
- Com a chave do sandbox do Asaas, o roteiro do README reproduz os fluxos da
  seção 9.
- Os dados do cartão nunca chegam abertos à API pela rede e nunca são
  gravados em log ou no banco, verificado nos testes.
- CI local verde; gitleaks sem achados no histórico.
- Demonstração no ar com o gateway falso, com a tela de espera enquanto a
  API acorda.

## Tasks

- `001-01` Base do monorepo, porta de gateway e gateway falso
- `001-02` Pedido com split, captura após aceite, recusa e prazo
- `001-03` Estornos e webhooks idempotentes
- `001-04` Carrinho, frete e cupom no split
- `001-05` Repasse aos vendedores
- `001-06` Checkout no navegador e painel do vendedor
- `001-07` Adaptador Asaas e validação no sandbox
- `001-08` README, ADRs, CI e demonstração no ar
