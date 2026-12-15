# 3. Porta de gateway e gateway de origem do pedido

- Status: aceita
- Data: 2026-11-09

## Contexto

O domínio (pedido, aceite, estorno, repasse) não deve depender do formato de
um provedor de pagamento. E trocar de provedor não pode quebrar os pedidos
que já existem: um estorno precisa ir para quem cobrou.

## Decisão

- O domínio só conhece a porta `PaymentGateway`
  (`apps/api/src/payments/gateway.port.ts`) e tipos próprios
  (`GatewayCharge`, `GatewayEvent`). Cada provedor é um adaptador.
- Um gateway falso, persistido no banco e determinístico, implementa a mesma
  porta: cartões de teste escolhem o cenário (aprovado, recusado, erro
  temporário, tempo esgotado) e os webhooks são assinados com HMAC. Ele
  sustenta os testes e a demonstração sem credenciais.
- Cada pedido grava o gateway que o processou (`orders.gateway`). Captura,
  cancelamento, estorno e repasse usam sempre esse gateway (`forOrigin`); só
  os pedidos novos seguem a configuração (`forNewOrders`).
- A porta declara as capacidades do provedor (`deferredCapture`,
  `nativeSplit`), e o domínio escolhe o caminho por elas, não pelo nome.

## Consequências

- Dá para trocar o provedor dos pedidos novos sem migrar os antigos.
- Um provedor que não oferece uma operação recusa com erro explícito, em vez
  de o domínio testar `if (gateway === "...")`.
