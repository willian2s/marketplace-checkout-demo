# Checkout de marketplace com split

Projeto de demonstração, escrito do zero, de um checkout de marketplace:
carrinho com vários vendedores, frete e cupom, pagamento com cartão ou Pix,
split entre plataforma e vendedores, captura só depois do aceite do vendedor,
estornos, webhooks idempotentes e repasse.

> Em construção. O README completo (diagramas, decisões e roteiro do sandbox)
> chega ao fim da primeira versão.

## Rodar localmente

Requer Node.js 24 e Docker.

```bash
docker compose up --build   # API em http://localhost:3001 e PostgreSQL na porta 5433
```

Para desenvolver fora do Docker:

```bash
npm install
cp .env.example apps/api/.env
docker compose up -d db
npm run db:migrate -w @checkout-demo/api
npm run db:seed -w @checkout-demo/api
npm run dev -w @checkout-demo/api
```

## Verificações

O CI roda na máquina, sem GitHub Actions, e não precisa de credenciais
(tudo no gateway falso):

```bash
npm run ci        # lint, tipos, formatação, testes, build e gitleaks no histórico
npm run ci:full   # o de cima e os E2E da API e do checkout (sobe o PostgreSQL)
```

O `ci:full` sobe o banco com `docker compose` e cria sozinho o banco
`checkout_test` dos E2E. O gitleaks usa o binário local, se houver, ou a
imagem oficial no Docker; falsos positivos conferidos ficam em
`.gitleaksignore`. Rode o `ci:full` antes de cada push.

## Sandbox do Asaas

Sem credenciais, tudo roda no gateway falso. Para usar o sandbox do Asaas, que
cobra o cartão na hora com split nativo e paga cada vendedor direto na
carteira dele:

1. Crie uma conta em [sandbox.asaas.com](https://sandbox.asaas.com), de
   preferência só para esta demonstração (webhooks e validação de saque valem
   para a conta inteira). No painel: habilite o split em Integrações >
   Segurança, cadastre uma chave Pix (sem ela o QR Code não é gerado) e gere
   a chave da API.
2. Preencha as variáveis `ASAAS_*` de `apps/api/.env` (veja `.env.example`) e
   crie as subcontas dos vendedores, que guardam a carteira de cada um:

   ```bash
   npm run asaas:sellers -w @checkout-demo/api
   ```

3. Exponha a API com um túnel HTTPS (`ngrok http 3001` ou
   `cloudflared tunnel --url http://localhost:3001`) e aponte o webhook:

   ```bash
   npm run asaas:webhook -w @checkout-demo/api -- https://<túnel>/webhooks/asaas
   ```

4. Para o estorno Pix sair sem o token SMS, ative em Integrações > Segurança a
   "Validação de saque via Webhook" com a URL
   `https://<túnel>/webhooks/asaas/withdrawal-validation`, o mesmo
   `ASAAS_WEBHOOK_TOKEN` e só a opção "estornos Pix". A API aprova apenas
   estornos que ela mesma pediu.
5. Suba a API com `PAYMENT_GATEWAY=asaas`. No checkout, use os cartões de
   teste listados no formulário; no Pix, "Simular pagamento" confirma a
   cobrança no sandbox e o pedido muda quando o webhook chega.

Os testes de contrato (`test/payments/asaas-gateway.test.ts`) rodam sem rede,
com respostas gravadas do sandbox e sem dados pessoais. Para regravar:
`npm run asaas:record -w @checkout-demo/api`.

## Licença

MIT. Feito por [Willian Silva](https://www.mwconsulting.dev.br/?utm_source=github&utm_medium=referral&utm_campaign=marketplace-checkout-demo&utm_content=readme), da MWConsulting.
