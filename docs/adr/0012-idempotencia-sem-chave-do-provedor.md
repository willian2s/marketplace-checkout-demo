# 12. Idempotência sem chave do provedor (Asaas)

- Status: aceita
- Data: 2026-12-03

## Contexto

O Asaas não aceita chave de idempotência. Depois de um tempo esgotado, não dá
para saber se a cobrança foi criada; repetir às cegas pode cobrar duas vezes.

## Decisão

- Cada cobrança leva um `externalReference` derivado da operação (por
  exemplo, `order:<id>:charge`). Antes de criar, o adaptador consulta por ele
  e devolve a cobrança existente.
- Estornos: o adaptador compara o total já estornado no Asaas com o que o
  domínio sabe (`alreadyRefunded`). Se o Asaas já tem o estorno, não estorna
  de novo; se o total não bate com nenhum dos dois cenários, recusa em vez de
  estornar às cegas.
- Os estornos de um mesmo pedido são concluídos um por vez, do mais antigo
  para o mais novo, para a comparação valer.

## Consequências

- Repetir uma chamada é seguro, com uma consulta a mais.
- A garantia depende de a consulta enxergar a cobrança recém-criada; os
  testes de contrato com respostas gravadas cobrem a repetição.
