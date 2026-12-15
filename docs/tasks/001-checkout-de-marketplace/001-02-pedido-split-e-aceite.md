# TASK 001-02 — Pedido com split, captura após aceite, recusa e prazo

## Objective

Implementar o pedido com subpedidos por vendedor, a máquina de estados e o fluxo autorizar → aceitar → capturar com split (spec 001, seção 4), sem frete e cupom ainda (001-04).

## Scope

Work ONLY on:

- `apps/api/src/modules/orders` e `apps/api/src/modules/payments`
- schema Prisma de pedido, subpedido e cobrança
- tarefa de prazo de aceite e o endpoint protegido que a dispara
- testes unitários e E2E da API

## Constraints

- Transições permitidas num lugar só; transição inválida é erro, nunca ignorada.
- Captura quando todos os vendedores responderam: parcial só dos aceitos, com o split recalculado.
- Pix sem pré-autorização: pago na confirmação, recusa vira estorno parcial.
- Pedido guarda o gateway de origem; captura e cancelamento usam sempre ele.
- Tarefa de prazo idempotente e segura com mais de uma instância.

## Acceptance Criteria

- E2E: dois vendedores aceitam → captura total com split; um aceita e outro recusa → captura parcial; ninguém responde → cancelamento no prazo.
- Teste de concorrência: dois aceites simultâneos do mesmo subpedido produzem uma única transição.
- Teste de que a captura usa o gateway de origem mesmo com outro gateway configurado para pedidos novos.
