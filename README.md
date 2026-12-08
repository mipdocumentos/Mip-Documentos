# MIP Documentos

Aplicação web para gestão de documentos, taxas, anexos, vencimentos e actividade. **A única aplicação publicada está na raiz do repositório** (`index.html`, `config.js` e `vercel.json`); a raiz é também o Root Directory a usar na Vercel. As antigas pastas de versões locais/demo foram removidas para evitar publicar por engano uma variante diferente.

## Deploy na Vercel

1. Importe este repositório e mantenha **Root Directory** como `.` (raiz).
2. Configure `config.js` com o Project URL e a chave pública (publishable/anon) do mesmo projecto Supabase.
3. Faça deploy. Não use chave `service_role` no browser.

Para testar localmente, use `npm install -g vercel` e `vercel dev` na raiz. Verificações: `npm test` ou `npm run check` (Node.js 18+).

## Configuração do Supabase e login

A aplicação usa **Supabase Auth por email/password**. Uma conta criada em Authentication → Users, por si só, ainda não tem autorização/perfil na aplicação: é necessário criar uma linha correspondente em `public.app_users`, com `auth_id` igual ao UUID da conta Auth. Sem essa associação, o login Auth pode validar a password, mas a aplicação não sabe o nome/papel do utilizador e bloqueia a sessão.

1. No Supabase, execute `supabase/schema-producao.sql` pelo SQL Editor (ou aplique as migrations em `supabase/migrations/`).
2. Crie a conta em **Authentication → Users → Add user**.
3. Associe-a a um perfil pelo SQL Editor, substituindo UUID, email e nome:

```sql
insert into public.app_users (auth_id, email, nome, role)
values ('UUID-DA-CONTA-AUTH', 'pessoa@exemplo.com', 'Nome Completo', 'operador');
```

Papéis aceites: `gestor` (inclui operações de gestão) e `operador`. A política RLS permite ao utilizador ler o seu próprio perfil. O ecrã de login agora diferencia falha de credenciais, falha de leitura por RLS e ausência de perfil.

## Estrutura

- `index.html` — aplicação web canónica, servida pela Vercel.
- `config.js` — configuração pública do cliente Supabase.
- `vercel.json` — configuração de headers e rotas do deploy.
- `supabase/schema-producao.sql` — schema recomendado para produção.
- `supabase/migrations/` — migrations SQL correspondentes.
- `supabase/schema-demo.sql` — schema legado/demo; **não usar em produção**.
- `tests/` — testes da lógica da aplicação e verificações de integridade.

## Segurança e dados

A chave publishable/anon é pública por desenho; a segurança depende das políticas RLS no Supabase. Nunca publique a chave `service_role`. Antes de executar alterações de schema ou ligar dados reais, faça backup da base de dados. Os utilizadores e documentos da versão de produção devem ser geridos no Supabase; não use os logins de demonstração legados.
