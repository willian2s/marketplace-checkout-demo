# TASK 001-07 — Adaptador Asaas e validação no sandbox

## Objective

Implementar a porta de gateway com a API do Asaas e validar os fluxos no sandbox (spec 001, seção 9).

## Scope

Work ONLY on:

- `apps/api/src/payments/gateways/asaas`
- criação das subcontas dos vendedores do seed por script, pela API
- cifra dos dados do cartão no navegador (chave pública da API, Web Crypto) e tokenização no servidor
- teste de contrato com respostas gravadas
- roteiro do sandbox no README (chave, webhook, subcontas, validação de saque)

## Constraints

- Chave da API só no `.env` local, nunca no repositório nem no CI; os dados de teste dos vendedores também.
- Sem captura adiada: cartão e Pix cobrados na hora com o split na criação; a recusa do vendedor vira estorno da parte dele.
- Sem chave de idempotência no provedor: referência externa por operação, consultada antes de repetir.
- Dados do cartão decifrados só em memória, nunca em log nem no banco.

## Acceptance Criteria

- Teste de contrato passa sem rede.
- Roteiro manual executado no sandbox: dois vendedores com frete e cupom, cartão cobrado com split, recusa de um vendedor com estorno da parte dele, estorno parcial, Pix confirmado e webhook duplicado ignorado.
