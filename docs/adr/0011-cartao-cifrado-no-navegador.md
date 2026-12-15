# 11. Cartão cifrado no navegador (Asaas)

- Status: aceita
- Data: 2026-12-03

## Contexto

O Asaas tokeniza o cartão só pela API, com a chave secreta. O navegador não
pode chamar essa API, então os dados do cartão precisam passar pela nossa.

## Decisão

- Na subida, a API gera um par de chaves RSA 2048 só em memória e publica a
  chave pública em `GET /checkout/config`.
- O checkout cifra número, nome, validade e CVV com RSA-OAEP e SHA-256 (Web
  Crypto) e manda um envelope `enc1.<keyId>.<cifra>` no lugar do token.
- A API decifra em memória, tokeniza no Asaas e cobra. Envelope de outra
  chave (por exemplo, depois de uma reinicialização) é recusado como cartão
  inválido, sem chamar o provedor.
- Os dados do cartão nunca entram em log nem no banco.

## Consequências

- O número do cartão fica fora de logs, proxies e ferramentas no caminho.
- **Não reduz o escopo de PCI DSS:** a API ainda vê o cartão aberto em
  memória. Num sistema real, o certo é um provedor com tokenização no
  navegador ou um cofre de cartões certificado.
- Reiniciar a API invalida os envelopes ainda não enviados; o comprador
  recarrega a página.
