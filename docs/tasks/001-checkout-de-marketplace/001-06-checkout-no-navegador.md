# TASK 001-06 — Checkout no navegador e painel do vendedor

## Objective

Construir as telas da spec 001, seção 8, em `apps/web`, usando a API das tasks anteriores com o gateway falso.

## Scope

Work ONLY on:

- `apps/web`: vitrine e carrinho, checkout em uma página (e-mail, CEP com tabela local, frete por vendedor, cupom, resumo com a divisão por vendedor), pagamento com cartão e Pix, acompanhamento do pedido, painel do vendedor e linha do tempo de eventos
- tokenizador falso no navegador, atrás de uma interface que um provedor real também implementa
- tela "Acordando a demonstração" enquanto a API não responde
- E2E com Playwright

## Constraints

- PT-BR, responsivo, claro e escuro, WCAG AA, sem biblioteca de componentes.
- Dados do cartão nunca vão para a API, só o token.
- Faixa fixa "Demonstração. Nenhum pagamento é real." com links para o repositório e para o site; aviso para não usar dados reais.

## Acceptance Criteria

- E2E: cartão aprovado, cartão recusado, Pix com "simular pagamento", cupom inválido e válido, troca de modalidade de frete, aceite e recusa no painel do vendedor; desktop e mobile.
- Teste de que a requisição de pagamento não contém número nem CVV do cartão.
