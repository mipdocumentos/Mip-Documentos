# MIP Documentos

Aplicação web para gestão de documentos, taxas, anexos, vencimentos e actividade. **A única aplicação publicada está na raiz do repositório** (`index.html`, `css/styles.css`, `js/app.js`, `config.js` e `vercel.json`); a raiz é também o Root Directory a usar na Vercel. As antigas pastas de versões locais/demo foram removidas para evitar publicar por engano uma variante diferente.

## Deploy na Vercel

1. Importe este repositório e mantenha **Root Directory** como `.` (raiz).
2. Configure `config.js` com o Project URL e a chave pública (publishable/anon) do mesmo projecto Supabase.
3. Faça deploy. Não use chave `service_role` no browser.

Para testar localmente, use `npm install -g vercel` e `vercel dev` na raiz. Verificações: `npm test` ou `npm run check` (Node.js 18+).

## Configuração do Supabase e login

A aplicação usa **Supabase Auth por email/password**. Uma conta criada em Authentication → Users, por si só, ainda não tem autorização/perfil na aplicação: é necessário criar uma linha correspondente em `public.app_users`, com `auth_id` igual ao UUID da conta Auth. Sem essa associação, o login Auth pode validar a password, mas a aplicação não sabe o nome/papel do utilizador e bloqueia a sessão.

1. No Supabase, execute `supabase/schema-producao.sql` pelo SQL Editor (ou aplique as migrations em `supabase/migrations/`).
2. Aplique também `supabase/migrations/20261208000400_auth_profile_autoprovision.sql` (ou volte a executar o schema completo). Um trigger cria automaticamente `app_users` para cada conta Auth e associa contas preexistentes por email; o papel atribuído automaticamente é sempre `operador`.
3. Crie contas em **Authentication → Users → Add user**. Para promover alguém a gestor, use o SQL Editor com o email exacto:

```sql
update public.app_users
set role = 'gestor'
where email = 'pessoa@exemplo.com';
```

### Inserção manual (se a migration 004 ainda não foi aplicada)

Depois de criar o utilizador em **Authentication → Users**, pode associá-lo pelo email. A consulta abaixo só insere se encontrar a conta Auth e não altera um perfil que já esteja associado:

```sql
insert into public.app_users (auth_id, email, nome, role)
select id, lower(email), 'Nome Completo', 'operador'
from auth.users
where lower(email) = lower('pessoa@exemplo.com')
on conflict (email) do update
  set auth_id = excluded.auth_id
  where public.app_users.auth_id is null;
```

Confirme que foi criado/associado com:

```sql
select id, auth_id, email, nome, role
from public.app_users
where lower(email) = lower('pessoa@exemplo.com');
```

Papéis aceites: `gestor` (inclui operações de gestão) e `operador`. A aplicação requer Supabase Auth; já não utiliza as contas e os dados de exemplo locais. Não inclua coluna `pass` em produção: o login usa Supabase Auth, e o schema de produção remove intencionalmente a antiga coluna de password em texto simples. `supabase/schema-demo.sql` é apenas para a variante demo; não misture esse schema com o de produção. Mantenha o cadastro público desactivado no Supabase se só administradores devem criar contas. O ecrã continua a reportar erros de Auth, RLS e perfil de forma distinta.

## Estrutura

- `index.html` — estrutura e marcação da aplicação.
- `css/styles.css` — estilos da aplicação.
- `js/app.js` — lógica, renderização dinâmica e eventos.
- `storage-r2.js` — integração opcional com Cloudflare R2.
- `config.js` — configuração pública do cliente Supabase.
- `vercel.json` — configuração de headers e rotas do deploy.
- `supabase/schema-producao.sql` — schema recomendado para produção.
- `supabase/migrations/` — migrations SQL correspondentes.
- `supabase/schema-demo.sql` — schema legado/demo; **não usar em produção**.
- `tests/` — testes da lógica da aplicação e verificações de integridade.
- `automation/whatsapp/` — bot de WhatsApp que envia ao grupo da empresa os alertas de vencimento e os relatórios de actualização (ver `automation/whatsapp/README.md`).

## Bot de WhatsApp (grupo da empresa)

O bot em `automation/whatsapp/` mantém o grupo da empresa informado sobre o estado dos documentos:

- **Resumo de vencimentos** (diário e a pedido), no mesmo formato do painel:
  `🔴 Expirados / em atraso`, `🟠 Críticos (≤15 dias)`, `🟡 Atenção (≤30 dias)` e `🟢 Dentro do prazo`.
- **Relatório imediato** sempre que um documento é criado, actualizado ou renovado — com vencimento antes → depois, valor, novo estado e anexo.
- **Aviso de transição** quando um documento expira ou entra em estado crítico (sem repetir todos os dias).
- **Comandos no grupo**: `!mip estado`, `!mip pendentes`, `!mip enviar`, `!mip grupo`, `!mip silenciar`, `!mip ativar`, `!mip ajuda`.

A regra de risco é a mesma da aplicação (incluindo os 90 dias para documentos de estrangeiros).
A aplicação já inclui o botão **📲 Resumo para WhatsApp** (aba Relatório) e regista automaticamente um pedido de relatório ao guardar documentos; um trigger SQL faz o mesmo para alterações feitas directamente na base de dados.

### Arranque rápido

```bash
cd automation/whatsapp
npm install
cp .env.example .env      # SUPABASE_SERVICE_ROLE_KEY, grupo e números de gestor
npm run demo              # painel + mensagens de exemplo (sem credenciais)

npm run qr                                    # 1. ligar o número por QR code
#   ou, sem ecrã:
npm run pareamento -- --numero 258841234567    #    código de 8 dígitos no telemóvel
npm run grupos                                # 2. descobrir o JID do grupo
npm start                                     # 3. bot + agendador + painel (:3001)
```

A ligação usa [Baileys](https://github.com/WhiskeySockets/Baileys) 7 — uma sessão
normal de WhatsApp, por isso **funciona em grupos** (a Cloud API oficial da Meta
não envia para grupos). A sessão fica em `automation/whatsapp/sessao/`, é
reutilizada em todos os arranques e nunca vai para o Git. Se a ligação cair, o
bot reconecta sozinho (espera progressiva, 8 tentativas) e retoma os avisos.

Gestão da sessão: `npm run sessao` (estado), `npm run terminar-sessao` (apagar).
No painel: QR code em imagem, «Obter código» de emparelhamento e «Terminar sessão».

### Manter a correr 24/7

- **Docker**: `docker compose up -d --build` em `automation/whatsapp/`
  (`Dockerfile` + `docker-compose.yml`, volumes para sessão e dados, `restart: unless-stopped`).
- **systemd**: `deploy/mip-whatsapp.service` (instruções no topo do ficheiro).
- **Cron / GitHub Actions**: `npm run ronda` com `WHATSAPP_CANAL=webhook`.

`GET /health` devolve o estado da ligação e da sessão — use-o no monitor de uptime.

Antes, execute no Supabase a migration `supabase/migrations/20261209000100_whatsapp_bot.sql`
(já incluída em `supabase/schema-producao.sql`). A chave `service_role` fica **só** no `.env`
do bot — nunca no `config.js` do browser. Instruções completas, canais (Baileys por QR ou
gateway Cloud API) e modo cron em [`automation/whatsapp/README.md`](automation/whatsapp/README.md).

## Segurança e dados

A chave publishable/anon é pública por desenho; a segurança depende das políticas RLS no Supabase. Nunca publique a chave `service_role`. Antes de executar alterações de schema ou ligar dados reais, faça backup da base de dados. Os utilizadores e documentos da versão de produção devem ser geridos no Supabase; não use os logins de demonstração legados.
