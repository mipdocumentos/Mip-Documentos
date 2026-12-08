-- 001: Tabelas base do MIP DOCUMENTOS
-- Idempotente: pode ser executada várias vezes sem erro.

-- Empresas / clientes
create table if not exists companies (
  id bigint generated always as identity primary key,
  nome text not null,
  nuit text,
  cont text,
  loc text,
  created_at timestamptz not null default now()
);

-- Documentos e taxas
create table if not exists documents (
  id bigint generated always as identity primary key,
  empresa_id bigint not null references companies(id) on delete cascade,
  tipo text not null,
  num text,
  ent text,
  emi date,
  val date not null,
  per text default 'Anual',
  valor numeric default 0,
  resp text,
  loc text,
  obs text,
  regime text,
  anexo text,
  created_at timestamptz not null default now()
);
create index if not exists documents_empresa_idx on documents(empresa_id);
create index if not exists documents_val_idx on documents(val);

-- Renovações / histórico de pagamentos
create table if not exists renewals (
  id bigint generated always as identity primary key,
  documento_id bigint not null references documents(id) on delete cascade,
  d date not null,
  v numeric default 0,
  n text,
  anexo text,
  created_at timestamptz not null default now()
);
create index if not exists renewals_doc_idx on renewals(documento_id);

-- Perfis ligados ao Supabase Auth (sem coluna de password)
create table if not exists app_users (
  id bigint generated always as identity primary key,
  auth_id uuid references auth.users(id) on delete cascade,
  email text not null unique,
  nome text not null,
  role text not null default 'operador' check (role in ('gestor','operador'))
);

-- Índice único em auth_id (um perfil por conta Auth)
create unique index if not exists app_users_auth_id_uidx
  on app_users (auth_id)
  where auth_id is not null;

-- Registo de actividade (auditoria)
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  quem text,
  papel text,
  acao text not null,
  detalhe text,
  created_at timestamptz not null default now()
);

-- ---------- Migração de instalações anteriores (versão demo) ----------
-- Remove a coluna de password em texto claro, se existir
alter table app_users drop column if exists pass;

-- Garante a coluna auth_id (caso a tabela tenha sido criada pelo schema demo)
alter table app_users
  add column if not exists auth_id uuid references auth.users(id) on delete cascade;
