# TASK 001-08 — README, ADRs, CI e demonstração no ar

## Objective

Documentar, automatizar as verificações e publicar a demonstração (spec 001, seções 10 e 11).

## Scope

Work ONLY on:

- `README.md` em PT-BR (problema, link da demonstração, diagrama de sequência em Mermaid, tabela do split de um pedido de exemplo, como subir e testar, roteiro do sandbox, origem do código, passo a passo do deploy)
- `docs/adr/` com as decisões de arquitetura
- CI local (lint, tipos, formatação, testes, build, gitleaks, imagem da API, E2E da API e do checkout) e Dependabot para npm
- configuração de deploy: Vercel (`apps/web`, com o cron da limpeza diária), Render (`apps/api`, plano gratuito) e Neon (plano gratuito)

## Constraints

- A demonstração usa só o gateway falso; nenhuma credencial do Asaas nos serviços publicados.
- Limite de requisições por IP na API pública; endpoint de tarefas protegido por segredo.
- Conferir os limites dos planos gratuitos nas páginas oficiais e registrá-los no README.
- Criação das contas e dos segredos nos provedores com o passo a passo no README.

## Acceptance Criteria

- CI verde; gitleaks sem achados no histórico.
- Demonstração no ar conferida em desktop e mobile, claro e escuro, incluindo a tela de espera com a API hibernada.
- Cópia limpa do repositório sobe com `docker compose up` e passa `npm test` sem credenciais.
