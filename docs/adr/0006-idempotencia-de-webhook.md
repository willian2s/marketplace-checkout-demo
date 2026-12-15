# 6. Webhooks idempotentes

- Status: aceita
- Data: 2026-11-09

## Contexto

Provedores reenviam webhooks, às vezes em paralelo e fora de ordem. Processar
o mesmo evento duas vezes pode marcar um estorno em dobro ou mover o pedido
para trás.

## Decisão

- Um endpoint por gateway (`POST /webhooks/:gateway`).
- A autenticidade é verificada antes de qualquer acesso ao banco: HMAC no
  gateway falso, token `asaas-access-token` no Asaas, ambos comparados em
  tempo constante.
- A tabela `webhook_events` tem chave única `(gateway, event_id)`. O registro
  do evento (`INSERT ... ON CONFLICT DO NOTHING`) e o efeito no pedido
  acontecem na mesma transação
  (`apps/api/src/modules/webhooks/webhooks.service.ts`). Evento repetido
  responde 200 sem efeito.
- A máquina de estados recusa transições para trás, então um evento atrasado
  não desfaz um estado mais novo.
- Eventos de tipos que o domínio não usa respondem 200 sem gravar nada, para
  o provedor não reenviar.

## Consequências

- Entregas simultâneas do mesmo evento são seguras: a segunda espera a
  primeira terminar e cai no conflito.
- Os logs registram tipo e id do evento, nunca o corpo nem dados pessoais.
