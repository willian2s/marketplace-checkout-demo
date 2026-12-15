# 9. Cobrança imediata em provedor sem captura adiada

- Status: aceita
- Data: 2026-12-03

## Contexto

O Asaas não reserva valor no cartão para capturar depois: a cobrança é feita
na hora. A captura após o aceite ([ADR 1](0001-captura-apos-aceite.md)) não
existe nesse provedor.

## Decisão

- A porta declara `deferredCapture: false`. Com isso, o cartão segue o mesmo
  caminho do Pix: o pedido nasce pago, já com o split de todos os vendedores,
  o aceite não cobra nada e a recusa vira estorno da parte do vendedor
  recusado.
- O gateway falso continua com reserva e captura, e ganhou o modo
  `FAKE_GATEWAY_CAPTURE=immediate`, que imita o Asaas nos testes E2E.
- No Asaas, o estorno parcial do cartão pode ser recusado no mesmo dia da
  cobrança. O adaptador trata isso como indisponibilidade: o estorno fica
  pendente e é concluído pela tarefa periódica.

## Consequências

- Recusas viram estornos, com a demora do estorno no extrato do comprador.
- O domínio tem dois caminhos, escolhidos pela capacidade do provedor, e os
  dois são cobertos por E2E.
