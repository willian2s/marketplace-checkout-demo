# 7. Prazo de aceite e cancelamento automático

- Status: aceita
- Data: 2026-11-09

## Contexto

Uma autorização no cartão expira depois de alguns dias. Se o vendedor não
responder, o dinheiro do comprador fica preso e a reserva acaba vencendo sem
que o pedido mude.

## Decisão

- Cada pedido tem um prazo de aceite (`ACCEPTANCE_WINDOW_MINUTES`, padrão de
  48 horas), menor que a validade da autorização.
- Uma tarefa periódica (`POST /internal/jobs/run`, protegida por
  `x-jobs-secret`) marca como `expired` os subpedidos sem resposta no prazo;
  eles contam como recusa e o pedido é liquidado com os aceitos.
- A mesma tarefa entrega webhooks pendentes do gateway falso, conclui
  estornos e repasses parados e roda também na subida da API.
- Tudo é idempotente: cada troca é um `UPDATE ... WHERE status = ...`, então
  duas instâncias rodando juntas não expiram nem liquidam duas vezes.

## Consequências

- O agendamento pode ser externo e simples (um cron chamando o endpoint).
- Com a API hibernada, o prazo só é aplicado quando ela acorda; o efeito é o
  mesmo, só mais tarde.
