# 5. Limite de uso do cupom com contagem atômica

- Status: aceita
- Data: 2026-11-09

## Contexto

Cupons têm limite total de usos e limite por comprador. Dois pedidos ao mesmo
tempo com o último uso disponível não podem passar os dois. Pedidos que não se
concretizam devem devolver o uso.

## Decisão

- O uso é reservado na mesma transação que cria o pedido, com
  `UPDATE ... WHERE used_count < max_uses`
  (`apps/api/src/modules/coupons/coupon-db.ts`). O PostgreSQL trava a linha
  do cupom; o pedido concorrente espera e reavalia com o valor novo.
- O limite por comprador conta pelo hash do e-mail, nunca pelo e-mail em
  texto, sob a mesma trava.
- Pagamento confirmado confirma o uso; pedido cancelado, recusado por todos
  ou com pagamento falho devolve. As trocas de status são condicionais, então
  devolver duas vezes não devolve em dobro.

## Consequências

- Sem fila nem trava na aplicação: a garantia vem do banco.
- Os E2E disputam o último uso com dois pedidos simultâneos e conferem que só
  um passa e o outro não deixa pedido no banco.
