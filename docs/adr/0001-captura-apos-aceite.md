# 1. Captura do cartão só depois do aceite do vendedor

- Status: aceita
- Data: 2026-11-09

## Contexto

Num marketplace, quem confirma que tem o produto é o vendedor, não a
plataforma. Cobrar o comprador na hora e depois estornar o que o vendedor
recusou gera estorno, taxa perdida e reclamação. Os provedores com captura
adiada permitem reservar o valor no cartão e cobrar depois.

## Decisão

O pedido gera um subpedido por vendedor e uma única autorização no cartão.
Nada é cobrado até todos os vendedores responderem. Então:

- todos aceitam: captura total, com o split de todos;
- parte aceita: captura parcial só dos aceitos, com o split recalculado, e o
  resto da reserva é liberado;
- ninguém aceita: a autorização é cancelada.

A máquina de estados (`apps/api/src/modules/orders/order-status.ts`) concentra
as transições permitidas, e cada mudança de status é um `UPDATE ... WHERE
status = <anterior>`.

## Consequências

- O comprador vê "valor reservado" até as respostas e só é cobrado pelo
  que foi aceito: recusa não gera estorno.
- O prazo de aceite precisa ser menor que a validade da autorização (ver
  [ADR 7](0007-prazo-de-aceite.md)).
- O Pix não tem reserva: é pago na confirmação e a recusa vira estorno. O
  mesmo vale para provedores sem captura adiada (ver
  [ADR 9](0009-cobranca-imediata-sem-captura-adiada.md)).
