# TASK 001-04 — Carrinho, frete e cupom no split

## Objective

Implementar carrinho com vários vendedores, frete simulado por vendedor e cupom, com efeito no split (spec 001, seção 3).

## Scope

Work ONLY on:

- `apps/api/src/modules/cart`, `shipping` e `coupons`
- ajustes no cálculo do split em `orders` e `payments`
- seed da tabela de frete e dos cupons de demonstração
- testes unitários, de concorrência e E2E da API

## Constraints

- Total sempre recalculado no servidor; o cliente nunca manda preço.
- Frete por tabela (faixa de CEP e peso), econômico e expresso, frete grátis por vendedor acima de um valor, cotação com validade curta e refeita na confirmação. Sem transportadora real.
- Cupom percentual com teto, valor fixo e frete grátis; validade, mínimo, limite total e por comprador (e-mail guardado como hash); bancado pela plataforma ou por um vendedor.
- Uso do cupom reservado na criação do pedido, confirmado no pagamento e devolvido em cancelamento ou expiração, com contagem atômica.
- Split por vendedor: produtos menos comissão, mais o frete dele, menos o desconto quando ele banca.

## Acceptance Criteria

- Testes do split com frete e cupom (os dois tipos de quem banca), conferindo que a soma das partes é igual ao total cobrado.
- Teste de concorrência: dois pedidos simultâneos com o último uso do cupom, só um passa.
- E2E: pedido com cupom cancelado devolve o uso.
