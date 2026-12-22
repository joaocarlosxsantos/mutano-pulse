# Mutano Pulse

Painel centralizado de observabilidade para múltiplos projetos web, com foco em saúde de disponibilidade, tráfego de rotas e atividade recente de produto.

## Arquitetura Híbrida (Push / Ping / Pull)

O Mutano Pulse combina três fluxos independentes para monitorar cada site cadastrado sem expor dados sensíveis:

1. **Push (`POST /api/v1/ingest/hit`)**: os sites conectados enviam eventos leves de acesso de página (`siteKey` + `path`). O Pulse valida origem/CORS, normaliza a rota, bloqueia *path traversal* e rotas privadas, e agrega contadores diários sem armazenar IPs brutos ou payloads de usuário.
2. **Ping (`GET|POST /api/cron/health` e refresh manual)**: executa verificações de saúde (`healthUrl` + status HTTP esperado) com proteção anti-SSRF (bloqueio de IPs privados/loopback, *DNS pinning* e sem seguir redirects) e armazena histórico com retenção de 90 dias.
3. **Pull (`snapshotUrl`)**: busca sob demanda ou via cron (quando o cache expira) um resumo estruturado (`PulseProductSnapshotV1`) nos endpoints `/api/pulse/snapshot` dos apps conectados, autenticando via segredo *write-only* cifrado em repouso com AES-256-GCM.

O agendamento em produção é feito via **Vercel Cron** (`vercel.json`), disparando `GET /api/cron/health` diariamente às `08:00 UTC` com header `Authorization: Bearer <CRON_SECRET>`.

## Variáveis de Ambiente

Configure as variáveis abaixo no ambiente local (`.env`) e no projeto Vercel (com integração Neon Postgres):

- `DATABASE_URL` — URL de conexão pooled do PostgreSQL/Neon (fallback automático para `POSTGRES_URL` quando injetado pela Vercel).
- `DIRECT_URL` — URL de conexão direta (non-pooling) usada nas migrations do Drizzle (fallback automático para `POSTGRES_URL_NON_POOLING` e `DATABASE_URL`).
- `PULSE_AUTH_SECRET` — Segredo de assinatura HMAC dos cookies de sessão administrativa.
- `APP_ENCRYPTION_KEY` — Chave para cifrar os segredos de snapshot dos sites em AES-256-GCM.
- `CRON_SECRET` — Token Bearer (>= 32 caracteres, sem placeholders) para autenticar `GET`/`POST` em `/api/cron/health`.
- `ADMIN_INITIAL_PASSWORD` — Senha inicial temporária usada apenas pelo script `admin:seed` (>= 8 caracteres; troca obrigatória no primeiro login).
- `PULSE_MCP_TOKEN` — Opcional (legado/bootstrap). Token Bearer do servidor MCP em `/api/mcp` (>= 32 caracteres, sem placeholders). O endpoint também aceita tokens ativos criados no painel em `/configuracoes` (aba **MCP e agentes**); se nenhuma fonte tiver token válido, responde 401.

## Conectar um Agente ao MCP

O endpoint `POST /api/mcp` implementa MCP (Streamable HTTP, JSON-RPC 2.0, protocolo `2025-03-26`).

Para autenticar, gere um token (`mp_mcp_...`) em `/configuracoes` (aba **MCP e agentes**) — ele é exibido uma única vez, armazenado apenas como hash SHA-256 e pode ser revogado a qualquer momento — ou use a variável `PULSE_MCP_TOKEN`. A mesma aba também exibe o JSON pronto de configuração (`mcpServers`). Envie o token no header:

```bash
curl -X POST https://<seu-dominio>/api/mcp \
  -H "Authorization: Bearer $PULSE_MCP_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Ferramentas: `pulse_get_overview`, `pulse_list_sites`, `pulse_get_site_details`, `pulse_get_incidents` (somente leitura) e `pulse_refresh_sites` (atualiza health e snapshot). Limite: 60 requisições por minuto por IP; corpo até 16 KiB.

Atenção: `pulse_get_site_details` com `includeUsers: true` devolve dados pessoais de usuários dos sites (nomes, status, atividade). E-mails são omitidos, mas o retorno ainda contém dados pessoais. Peça-os só quando necessário e não os replique em logs ou em canais públicos.

## Comandos Principais

```bash
npm run verify      # Executa testes (Vitest), typecheck (tsc) e build (next build)
npm run lint        # Executa ESLint em todo o projeto
npm run db:migrate  # Aplica as migrations do Drizzle no PostgreSQL/Neon
npm run admin:seed  # Cria o usuário 'admin' inicial de forma idempotente
```

## Guia Rápido: Conectar um Site

1. Acesse `/sites` no painel autenticado do Mutano Pulse e clique em **Novo site**.
2. Informe nome, slug, URL base, origens permitidas (CORS) e modo de rotas (`auto` ou `allowlist`).
3. Opcionalmente configure:
   - **Health URL** (ex.: `https://meuapp.com/api/health`) e status esperado.
   - **Snapshot URL** (ex.: `https://meuapp.com/api/pulse/snapshot`) e um segredo Bearer (*write-only*).
4. Copie na própria tela `/sites` o snippet de tracking:
   - **HTML/Beacon** direto para `/api/v1/ingest/hit`, ou
   - **Next.js Proxy + Tracker** (`/api/pulse/hit` no app cliente repassando para o Pulse).
5. Caso habilite o snapshot de produto, exponha no app conectado o endpoint `GET /api/pulse/snapshot` validando o header `Authorization: Bearer <segredo>` com comparação em tempo constante (`crypto.timingSafeEqual`).
