# 2. Valores em centavos inteiros e arredondamento explícito

- Status: aceita
- Data: 2026-11-09

## Contexto

Em ponto flutuante, `0.1 + 0.2` não é `0.3`. Num split, um centavo a mais ou a
menos vira diferença na conciliação, e a soma das partes precisa ser igual ao
total cobrado.

## Decisão

- Todo valor é `Cents`, um inteiro com tipo próprio
  (`packages/shared/src/money.ts`). A conversão recusa fração, negativo e
  inteiro inseguro; a subtração recusa resultado negativo.
- Percentuais em pontos-base (1250 = 12,5%).
- Comissão: a parte do vendedor é arredondada para baixo e a sobra (no
  máximo 1 centavo) fica com a plataforma, que responde por taxas e
  chargeback.
- Desconto percentual arredondado para baixo, a favor de quem banca.
- Rateios (desconto entre vendedores, estorno entre subpedidos) usam o
  método do maior resto (`allocate`): nenhum centavo é criado ou perdido.
- A conversão para reais só acontece na borda, no adaptador do provedor que
  usa reais (`toReais`/`fromReais` no Asaas).

## Consequências

- Os testes conferem que plataforma + vendedores = total em todos os casos,
  com frete, cupom e estorno parcial.
- Quem lê o código não precisa adivinhar a regra de arredondamento: ela está
  num lugar só.
