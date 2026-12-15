# TASK 001-03 — Estornos e webhooks idempotentes

## Objective

Implementar estorno total e parcial com chave de idempotência e o recebimento de webhooks com verificação de autenticidade e deduplicação (spec 001, seções 5 e 6).

## Scope

Work ONLY on:

- `apps/api/src/modules/payments` (estornos) e `apps/api/src/modules/webhooks`
- tabela `webhook_events` com chave única `(gateway, event_id)` e tabela de chaves de idempotência
- testes unitários e E2E da API

## Constraints

- Soma dos estornos nunca maior que o capturado, verificada no banco dentro de transação; split do estorno proporcional ao do pedido.
- Autenticidade verificada antes de qualquer processamento; registro do evento e efeito no pedido na mesma transação.
- Evento repetido responde 200 sem efeito; evento fora de ordem não faz o pedido voltar de estado.
- Logs sem dados pessoais nem payload completo.

## Acceptance Criteria

- E2E: estorno parcial e depois total; estorno repetido com a mesma chave não estorna duas vezes; estorno acima do capturado é recusado.
- E2E: Pix pago por webhook; webhook duplicado ignorado; webhook com assinatura inválida recusado; evento atrasado não regride o estado.
