# 4. Split com frete e cupom

- Status: aceita
- Data: 2026-11-09

## Contexto

Cada vendedor envia o próprio pacote e paga o próprio frete. Um cupom pode ser
bancado pela plataforma ou por uma loja. O split da cobrança precisa refletir
isso sem que alguém termine com valor negativo.

## Decisão

Por subpedido (`apps/api/src/modules/cart/pricing.ts`):

```
vendedor   = produtos − comissão + frete − desconto (se a loja banca)
plataforma = comissão − desconto (se a plataforma banca)
```

- A comissão incide sobre os produtos, antes do desconto; o frete é todo do
  vendedor.
- Cupom da plataforma: limitado à soma das comissões e repartido entre os
  subpedidos na proporção delas.
- Cupom de loja: vale só para os itens daquela loja e vai até a parte do
  vendedor.
- O total é sempre recalculado no servidor; o navegador nunca manda preço.

## Consequências

- Nenhuma parte fica negativa, então o split cabe numa única cobrança, sem
  transferência extra da plataforma para o vendedor.
- Um desconto maior que a comissão não é aplicado por inteiro: subsidiar
  além disso exigiria outro fluxo, fora do escopo.
