# TASK 001-05 — Repasse aos vendedores

## Objective

Implementar o repasse da parte de cada vendedor, confirmado por webhook e protegido contra pagamento em dobro (spec 001, seção 7), no gateway falso.

## Scope

Work ONLY on:

- `apps/api/src/modules/payouts` e a operação de transferência na porta e no gateway falso
- testes unitários e E2E da API

## Constraints

- Estados `transfer_requested` → `transferred` (e falha), com chave de idempotência por repasse.
- Repasse só de subpedido cobrado, descontados os estornos.
- Usa sempre o gateway de origem do pedido.

## Acceptance Criteria

- E2E: repasse confirmado por webhook; pedido de repasse repetido não transfere duas vezes; webhook de repasse duplicado ignorado.
