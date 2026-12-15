# 13. Validação de saque para o estorno Pix (Asaas)

- Status: aceita
- Data: 2026-12-15

## Contexto

No Asaas, um estorno Pix pedido pela API fica aguardando autorização por
token SMS ou aplicativo. Num fluxo automático (recusa do vendedor), ninguém
está ali para digitar o token. Não há endpoint para autorizar a ação.

## Decisão

- A conta usa a "Validação de saque via Webhook" só para estornos Pix: o
  Asaas chama `POST /webhooks/asaas/withdrawal-validation` antes de concluir
  o estorno.
- A API confere o token `asaas-access-token` e aprova só o estorno que ela
  mesma pediu: de uma cobrança de pedido do checkout e com o valor de um
  estorno registrado ou da recusa dos vendedores
  (`withdrawal-validation.service.ts`). Qualquer outro saque é recusado.

## Consequências

- O estorno da recusa sai sozinho, e um saque que a aplicação não pediu
  continua barrado.
- A validação vale para a conta inteira e para as subcontas. Por isso a conta
  do sandbox deve ser só desta demonstração.
- Se a URL ficar fora do ar, o Asaas cancela o estorno depois de 3 falhas
  seguidas; ele precisa ser pedido de novo.
