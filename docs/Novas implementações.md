# Melhorias de projeto

Levantamento das próximas melhorias da API, com a situação atual no código, a proposta e o tamanho estimado.

**Tamanho:** P = horas · M = alguns dias · G = uma semana ou mais.

## Visão geral

| #   | Melhoria                              | Categoria      | Tamanho | Prioridade                 |
| --- | ------------------------------------- | -------------- | ------- | -------------------------- |
| 1   | Corrida no `findOrCreate` de empresa  | Concorrência   | P       | Alta                       |
| 2   | `NODE_ENV=production`                 | Produção       | P       | Alta                       |
| 3   | Lock otimista no `PATCH`              | Concorrência   | M       | Alta                       |
| 4   | Idempotência nos POSTs                | Confiabilidade | M       | Alta                       |
| 5   | Autenticação JWT                      | Segurança      | M/G     | Alta                       |
| 6   | Versionamento (`/api/v1`)             | Contrato       | P       | Média (junto com o JWT)    |
| 7   | Fuso configurável                     | Tempo          | M       | Média                      |
| 8   | Preparação para produção              | Produção       | G       | Média                      |
| 9   | OpenAPI a partir dos schemas Zod      | Contrato       | P/M     | Média                      |
| 10  | Tipo de domínio desacoplado do Prisma | Arquitetura    | M       | Média                      |
| 11  | Cobertura de testes                   | Testes         | M       | Média                      |
| 12  | Contexto da requisição                | Arquitetura    | P       | Baixa                      |
| 13  | Rate limit e limite do body           | Segurança      | P       | Baixa                      |
| 14  | Escala da listagem                    | Desempenho     | M       | Baixa                      |
| 15  | Testes em paralelo                    | Testes         | P/M     | Baixa                      |
| —   | Organização por módulos               | Arquitetura    | M       | Só se surgir outro domínio |
| —   | Cache com Redis                       | Desempenho     | —       | Não recomendado            |
| —   | Tela de login                         | Front          | —       | Fora deste repositório     |

## Ordem sugerida

1. **Correções pequenas e concretas:** itens 1 e 2.
2. **Consistência:** itens 3 e 4. Os dois passam pelo `UnitOfWork` e podem ser feitos juntos.
3. **Quebra de contrato única:** itens 5 e 6.
4. **Tempo e produção:** itens 7 e 8.
5. **Contrato documentado:** item 9.

As decisões maiores (itens 3, 4, 5, 7 e 10) devem ganhar um ADR em `docs/adr`.

---

## Concorrência

### 1. Corrida no `findOrCreate` de empresa

**Situação atual:** `PrismaCompanyRepository.findOrCreate` busca o nome sem diferenciar maiúsculas (`mode: "insensitive"`) e, se não achar, faz `create`. A unique de `Company.name` diferencia maiúsculas.

**Problema:**

- Duas criações simultâneas com a mesma empresa: as duas não encontram, as duas tentam criar, e uma falha com `P2002`. O cliente recebe **500**.
- "Acme" e "ACME" criadas ao mesmo tempo passam pela unique e geram duas empresas.

**Proposta:**

- Coluna `nameNormalized` (minúsculas, sem acento, sem espaços extras) com unique, ou índice único em `lower(name)`.
- `upsert` pelo nome normalizado, ou captura do `P2002` seguida de nova busca.
- Teste de integração com duas criações em paralelo (`Promise.all`).

**Tamanho:** P, com migration.

### 3. Lock otimista no `PATCH`

**Situação atual:** o `move` e o `lose` usam update condicional pela etapa (ADR 0007). O `PATCH /opportunities/:id` não tem controle: quem grava por último vence. O `replaceItems` faz `deleteMany` seguido de `createMany`, e duas edições simultâneas podem intercalar.

**Proposta:**

- Coluna `version Int @default(0)` em `Opportunity`, incrementada em toda escrita.
- A resposta de detalhe devolve `ETag` com a versão. O `PATCH` exige `If-Match`.
- Update condicional `where: { id, version }`. Se nenhuma linha mudar, a resposta é **409 `VERSION_CONFLICT`**.
- O front recarrega a oportunidade e mostra o aviso.

**Tamanho:** M, com mudança no front.

## Confiabilidade

### 4. Idempotência nos POSTs

**Situação atual:** uma requisição repetida (retry de rede, clique duplo) em `POST /opportunities`, `/follow-up`, `/comments` ou `/snooze` grava duas vezes. O `move` e o `lose` já estão protegidos: a repetição cai em `SAME_STAGE`, `FINAL_STAGE` ou `STAGE_CONFLICT`.

**Proposta:**

- Header `Idempotency-Key` (UUID gerado pelo cliente), opcional no início e obrigatório depois.
- Tabela `IdempotencyKey`: `userId`, `key`, `requestHash`, `status`, `body`, `createdAt`, com unique em `(userId, key)`.
- A chave é gravada **na mesma transação** do `UnitOfWork`, então ação e registro são gravados juntos ou não são gravados.
- Mesma chave e mesmo corpo: devolve a resposta guardada. Mesma chave com outro corpo: **422 `IDEMPOTENCY_KEY_REUSED`**.
- Expiração das chaves após 24h (job ou limpeza na leitura).

**Tamanho:** M.

## Segurança

### 5. Autenticação JWT

**Situação atual:** o usuário vem do header `X-User-Id` (ADR 0008). Qualquer cliente consegue se passar por qualquer usuário. O único ponto de troca é o middleware `requireUser` (`src/middlewares/identity.ts`), e as regras de visibilidade já ficam no backend.

**Proposta:**

- `POST /auth/login` com senha guardada em hash (argon2).
- Access token curto (15 min) no header `Authorization: Bearer`.
- Refresh token em cookie `httpOnly`, `Secure`, `SameSite=Strict`, com rotação e revogação.
- `requireUser` passa a validar o token e extrair o usuário. Os use cases não mudam.
- O `X-User-Id` continua disponível só com uma flag de demonstração.
- CORS com `credentials: true` para o cookie.
- Alternativa: delegar a um provedor de identidade (OIDC) e só validar o token.

**Tamanho:** M/G.

### 13. Rate limit e limite do body

**Proposta:**

- `express.json({ limit: "100kb" })`.
- Rate limit global e um mais restrito no login (`express-rate-limit`; Redis só quando houver mais de uma instância).

**Tamanho:** P.

### Tela de login

Fica no front. Esta API entrega o endpoint e o contrato de erros do login.

## Contrato da API

### 6. Versionamento

**Proposta:** prefixo `/api/v1` em `src/routes/index.ts`. Fazer junto com o JWT, que já quebra o contrato, para o front migrar uma vez só.

**Tamanho:** P.

### 9. OpenAPI a partir dos schemas Zod

**Proposta:** gerar a especificação com `z.toJSONSchema` (Zod 4) a partir de `src/schemas`, servir com Swagger UI em `/docs` e validar no CI que a especificação está atualizada.

**Tamanho:** P/M.

## Tempo

### 7. Hora real e fuso configurável

**Situação atual:**

- A hora real já funciona: basta deixar `REFERENCE_DATE` vazio. Em produção a variável não é definida.
- O fuso `America/Sao_Paulo` está fixo em `src/domain/dates.ts`.
- `startOfLocalDay` usa o offset fixo `-03:00`. A conta fica errada se o horário de verão voltar ou se houver usuários em outro fuso.

**Proposta:**

- Variável `TIME_ZONE` (padrão `America/Sao_Paulo`) validada no `env.ts`.
- `startOfLocalDay` calculado pelo fuso, com `Temporal` ou `Intl`, sem offset fixo.
- Evolução: fuso por usuário, passado ao domínio junto com o `now`.
- Testes de fronteira em outro fuso e com mudança de horário.

**Tamanho:** M.

## Produção

### 2. `NODE_ENV=production`

**Situação atual:** o schema do `env.ts` aceita só `development` e `test`. Com `NODE_ENV=production` a API não inicializa.

**Proposta:** incluir `production` no enum e revisar o que muda por ambiente (logs, mensagem de erro interno).

**Tamanho:** P.

### 8. Preparação para produção

**Proposta:**

- **Dockerfile** da API (multi-stage, usuário sem privilégios, `prisma generate` no build).
- **Graceful shutdown:** no `SIGTERM`, `server.close()` e `prisma.$disconnect()`.
- **Logs estruturados** com pino e request id em cada resposta, no lugar do `console.error` do `error-handler`.
- **Health check** separado em liveness (`/health/live`) e readiness (`/health/ready`, com banco).
- **Migrations** aplicadas no deploy (`prisma migrate deploy`) antes de subir a nova versão.
- **Rastreio de erro** (Sentry ou similar) e métricas básicas (latência, taxa de erro).
- **Secrets** fora do repositório, pelo provedor de hospedagem.
- **Backup** do banco.

**Tamanho:** G.

## Arquitetura

### 10. Tipo de domínio desacoplado do Prisma

**Situação atual:** o domínio puro (ADR 0001) está bem separado, mas o tipo gerado pelo Prisma chega aos use cases: `OpportunityAction` recebe `Opportunity` de `generated/prisma`. Algumas regras se repetem:

- a etapa final é checada no `runOnOpen` e no `checkTransition`;
- `missingValueOrItems` é chamado no `move` e no `update`.

**Proposta:**

- Tipo de domínio `Opportunity` próprio, com o repositório convertendo a linha do Prisma.
- Opcionalmente, um agregado com `move()`, `lose()`, `snooze()` e `followUp()` que usa as funções puras atuais e concentra as invariantes.
- **Não** substituir as funções puras: elas são a parte mais testável do projeto.

**Tamanho:** M.

### 12. Contexto da requisição

**Situação atual:** todo use case recebe `(user, id, input, now)`.

**Proposta:** um objeto `RequestContext { user, now, requestId, idempotencyKey }`, que também serve para os itens 4 e 8.

**Tamanho:** P.

### Organização por módulos

A API já tem camadas (controller → use case → repositório com interface → Prisma). Trocar para outra estrutura de camadas traz pouco ganho. Se surgir um segundo domínio grande, agrupar por módulo: `src/modules/opportunities/{domain,use-cases,http,infra}`.

### Cache com Redis (não recomendado)

O board calcula os alertas a partir do `now` e muda conforme o usuário (visibilidade). Qualquer ação invalida o cache. O custo de invalidação é alto e o ganho é pequeno, porque o Postgres com os índices atuais atende bem. Redis faz sentido para rate limit ou chaves de idempotência quando houver mais de uma instância.

## Desempenho

### 14. Escala da listagem

**Situação atual:** `findVisibleCards` traz todas as oportunidades visíveis, e o `buildBoard` filtra e ordena em memória. Atende um time pequeno.

**Proposta:** documentar o limite e, quando necessário, paginar por coluna e levar a busca (`q`) e a situação para a consulta.

**Tamanho:** M.

## Testes

### 11. Cobertura de testes

**Situação atual:** `tests/routes/opportunities-move.test.ts` já cobre o `/move` ponta a ponta na API (supertest e banco real), inclusive o `STAGE_CONFLICT`.

**Proposta:**

- Testes de use case para `lose`, `update`, `snooze`, `follow-up` e `comment` (hoje só `create` e `move` têm).
- Testes de concorrência para os itens 1 e 3.
- Mutation testing (Stryker) em `src/domain`, principalmente nas transições.
- E2E com o front (Playwright) para o fluxo de mover card, se o front entrar na demonstração.
- Relatório de cobertura no CI.

**Tamanho:** M.

### 15. Testes em paralelo

**Situação atual:** `fileParallelism: false`, porque todos os arquivos usam o mesmo banco.

**Proposta:** um schema do Postgres por worker do Vitest, com as migrations aplicadas no `global-setup`.

**Tamanho:** P/M.
