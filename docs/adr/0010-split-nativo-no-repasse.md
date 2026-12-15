# 10. Split nativo no lugar do repasse

- Status: aceita
- Data: 2026-12-03

## Contexto

No gateway falso, o dinheiro entra na plataforma e o vendedor recebe por um
repasse separado, depois do prazo de arrependimento. O Asaas divide a própria
cobrança: a parte de cada vendedor cai na subconta dele.

## Decisão

- A porta declara `nativeSplit`. Com split nativo:
  - a cobrança leva o split de cada vendedor (`walletId` com `fixedValue`) e
    a plataforma fica com o restante;
  - o estorno de um subpedido devolve a parte do vendedor com
    `splitRefunds`, e a plataforma devolve a comissão;
  - não há repasse a pedir: a API responde `409 payout_by_split` e o painel
    do vendedor mostra "recebe pelo split".
- Sem split nativo, o repasse por transferência continua, com chave de
  idempotência e estado `transfer_requested` → `transferred`.

## Consequências

- No Asaas, quem define quando o vendedor recebe é o prazo do meio de
  pagamento (no Pix, na hora), não a regra do marketplace.
- Um estorno depois do recebimento sai da carteira do vendedor e pode falhar
  por falta de saldo. O erro é tratado e o estorno fica registrado como
  falho, para ação manual.
