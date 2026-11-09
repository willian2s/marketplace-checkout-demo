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

```bash
npm run lint
npm run typecheck
npm test        # sem nenhuma credencial: usa o gateway falso
npm run build

# E2E da API com PostgreSQL real (banco checkout_test, criado sozinho)
docker compose up -d db
npm run test:e2e -w @checkout-demo/api
```

## Licença

MIT. Feito por [Willian Silva](https://www.mwconsulting.dev.br/?utm_source=github&utm_medium=referral&utm_campaign=marketplace-checkout-demo&utm_content=readme), da MWConsulting.
