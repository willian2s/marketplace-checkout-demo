# Decisões de arquitetura

Registros curtos das decisões que moldam o projeto: o contexto, o que foi
decidido e o que isso custa.

| ADR                                               | Decisão                                                 |
| ------------------------------------------------- | ------------------------------------------------------- |
| [1](0001-captura-apos-aceite.md)                  | Captura do cartão só depois do aceite do vendedor       |
| [2](0002-valores-em-centavos.md)                  | Valores em centavos inteiros e arredondamento explícito |
| [3](0003-porta-de-gateway-e-gateway-de-origem.md) | Porta de gateway e gateway de origem do pedido          |
| [4](0004-split-com-frete-e-cupom.md)              | Split com frete e cupom                                 |
| [5](0005-limite-de-uso-do-cupom.md)               | Limite de uso do cupom com contagem atômica             |
| [6](0006-idempotencia-de-webhook.md)              | Webhooks idempotentes                                   |
| [7](0007-prazo-de-aceite.md)                      | Prazo de aceite e cancelamento automático               |
| [8](0008-tokenizacao-no-navegador.md)             | Tokenização do cartão no navegador                      |
| [9](0009-cobranca-imediata-sem-captura-adiada.md) | Cobrança imediata em provedor sem captura adiada        |
| [10](0010-split-nativo-no-repasse.md)             | Split nativo no lugar do repasse                        |
| [11](0011-cartao-cifrado-no-navegador.md)         | Cartão cifrado no navegador (Asaas)                     |
| [12](0012-idempotencia-sem-chave-do-provedor.md)  | Idempotência sem chave do provedor (Asaas)              |
| [13](0013-validacao-de-saque.md)                  | Validação de saque para o estorno Pix (Asaas)           |
