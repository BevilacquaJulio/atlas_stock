# Atlas Stock — Backend (NestJS)

API do ERP de gestão de blindagem de veículos. Migração do sistema PHP legado
para uma arquitetura **NestJS + Prisma 7 + MySQL**, tipada e testada.

## Stack

- **NestJS 11** (arquitetura modular: controller → service → repository)
- **Prisma 7** com driver adapter `@prisma/adapter-mariadb` + **MySQL**
- **Zod** via `nestjs-zod` (validação global de toda entrada)
- **JWT** access + refresh (rotação e revogação) + `bcryptjs`
- **helmet**, CORS travado por env, rate limiting (`@nestjs/throttler`)
- **pino** (logs estruturados), **Swagger** em `/api/docs`
- **Vitest** para testes

## Arquitetura em camadas

```
Controller (HTTP)  →  Service (regra de negócio)  →  Repository (Prisma)
```

O controller nunca acessa o Prisma direto. Toda resposta de erro sai no
formato padrão `{ error: { code, message } }` (filtro global de exceções).

## Como rodar

1. **Instalar dependências**
   ```bash
   npm install
   ```
2. **Configurar ambiente** — copie `.env.example` para `.env` e ajuste as
   variáveis `MYSQL_*`, `JWT_*` e `CORS_ORIGIN`:
   ```bash
   cp .env.example .env
   ```
3. **Gerar o Prisma Client**
   ```bash
   npm run prisma:generate
   ```
4. **Aplicar as migrations** (cria as tabelas no seu MySQL):
   ```bash
   npm run prisma:deploy
   ```
5. **Popular dados iniciais** (usuário admin + categorias):
   ```bash
   npm run db:seed
   ```
6. **Popular dados de demonstração** (opcional — cadastros, compras, projetos, financeiro):
   ```bash
   npm run db:populate
   ```
   Para repopular do zero: `POPULATE_RESET=1 npm run db:populate`
7. **Subir a API**
   ```bash
   npm run start:dev
   ```
   - API: `http://localhost:3000/api`
   - Docs (Swagger): `http://localhost:3000/api/docs`
   - Health: `GET /api/health` e `GET /api/health/ready`

> Login inicial (definido no seed): `admin@atlas.com`
> (altere via `SEED_ADMIN_*` no `.env`).

## Migrations (fluxo Prisma-owned)

O schema evolui em `prisma/schema.prisma`. A cada fase, o agente edita o schema
e **gera** os arquivos de migration; **você** aplica com `prisma migrate deploy`
— o agente nunca conecta no seu banco.

A migration inicial (`20260717120000_init`) cobre a **Fase 1**: autenticação +
cadastros (usuários, categorias, produtos, fornecedores, clientes, veículos,
movimentações de estoque).

## Escopo por fase

| Fase | Módulos | Status |
|------|---------|--------|
| 1 | Auth (JWT) + Cadastros + Estoque | ✅ implementado |
| 2 | Compras (+ despesa vinculada) | ✅ implementado |
| 3 | Projetos + Checklist + Consumo | ✅ implementado |
| 4 | Financeiro + Dashboard | ✅ implementado |

## Webhooks

Mudança de status de projeto, confirmação de compra e produto que chega ao estoque
mínimo geram um evento, gravado na mesma transação da operação. Um processo separado (`src/worker.ts`) faz os envios,
distribuídos pelo RabbitMQ quando `RABBITMQ_URL` está definida. O MySQL guarda o
estado e agenda as novas tentativas; a fila pode cair sem perder avisos.
O administrador cadastra os destinos e acompanha as entregas em `/webhooks`.

- **Corpo:** `{ id, tipo, criadoEm, dados }`, só com IDs, status e quantidades.
- **Assinatura:** padrão [Standard Webhooks](https://www.standardwebhooks.com).
  Cabeçalhos `webhook-id`, `webhook-timestamp` e `webhook-signature`, em que a
  assinatura é `v1,` + HMAC-SHA256 em base64 de `id.timestamp.corpo`. A chave é o
  que vem depois de `whsec_`, decodificado de base64.
- **Repetições:** o mesmo evento pode chegar mais de uma vez. Quem recebe deve
  descartar `webhook-id` já processado e recusar horário com mais de 5 minutos.
- **Falhas:** resposta fora de 2xx, ou em mais de 5 s, gera nova tentativa em
  1 min, 5 min, 30 min, 2 h e 12 h. Depois disso, o reenvio é manual.
- **Destinos:** só HTTPS na porta 443 e em endereço público; redirecionamentos não
  são seguidos. Trocar o `JWT_REFRESH_SECRET` invalida os segredos salvos: cadastre
  os destinos de novo.

Para testar localmente, com a API rodando (`npm run start:dev`):

1. Em `/webhooks`, cadastre `http://127.0.0.1:4000` (aceito só fora de produção) e
   copie o segredo.
2. Na raiz do repositório, com a variável `WEBHOOK_SECRET` definida com o segredo,
   rode `node scripts/receptor-webhook.mjs`.
3. Em `backend/`, rode `npm run start:worker` e mude o status de um projeto.

## Testes

```bash
npm test          # unit (Vitest)
npm run test:cov  # cobertura
```

## Decisões

- **Segredos só em env** — nada de credencial no código (o legado tinha a senha
  do banco hardcoded em `config/database.php`; aqui vai para `.env`).
- **Exclusão lógica** (`ativo = false`) como padrão nos cadastros; exclusão
  física apenas quando não há vínculos e restrita a Administrador.
- **Estoque transacional** — criar produto com estoque inicial e registrar
  movimentações ajustam saldo e custo médio dentro de uma transação Prisma.
- **RBAC em guard** (`@Roles`), nunca no controller.

## CI e deploy

Use npm run lint:check, npm run typecheck, npm test e npm run build.
O teste npm run test:e2e exige NODE_ENV=test, MYSQL_DATABASE=atlas_stock_ci e MYSQL_HOST=127.0.0.1, com migrations aplicadas, e RABBITMQ_HOST com o usuário ci/ci-rabbit.
Produção e configuração do pipeline: [guia CI/CD](../docs/ci-cd.md).
