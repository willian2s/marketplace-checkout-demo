# 8. Tokenização do cartão no navegador

- Status: aceita
- Data: 2026-11-09

## Contexto

Número, validade e CVV não devem passar pela API quando o provedor oferece
tokenização no navegador: menos dados sensíveis no caminho, nos logs e no
escopo de PCI DSS.

## Decisão

- O checkout tokeniza no navegador e manda à API só o token
  (`apps/web/src/lib/card-tokenizer.ts`), atrás da interface
  `CardTokenizer`.
- No gateway falso, o tokenizador valida o formato do cartão (tamanho do número, nome,
  validade e CVV) e
  devolve um token que só carrega o cenário de teste; os dados do cartão
  nunca saem do navegador.
- A API não aceita número de cartão no pedido, só `cardToken`.

## Consequências

- Trocar de provedor troca o tokenizador, não o resto do checkout.
- O Asaas não tokeniza no navegador; para ele, ver
  [ADR 11](0011-cartao-cifrado-no-navegador.md).
