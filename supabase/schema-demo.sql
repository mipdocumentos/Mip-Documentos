-- ============================================
-- MIP DOCUMENTOS — Esquema da base de dados
-- Correr no SQL Editor do Supabase (database.new -> SQL Editor)
-- ============================================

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
  anexo text,                    -- caminho no bucket Storage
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

-- Utilizadores e papéis (demo — em produção usar Supabase Auth)
create table if not exists app_users (
  id bigint generated always as identity primary key,
  email text not null unique,
  nome text not null,
  role text not null default 'operador' check (role in ('gestor','operador')),
  pass text not null             -- demo apenas: encriptar em produção
);

-- Registo de actividade (auditoria)
create table if not exists audit_log (
  id bigint generated always as identity primary key,
  quem text,
  papel text,
  acao text not null,
  detalhe text,
  created_at timestamptz not null default now()
);

-- Políticas de segurança (RLS) — PERMISSIVAS para arranque rápido.
-- ATENÇÃO: restringir antes de usar com dados reais (ver README).
alter table companies  enable row level security;
alter table documents  enable row level security;
alter table renewals   enable row level security;
alter table app_users  enable row level security;
alter table audit_log  enable row level security;
-- Idempotente: remover políticas antigas antes de recriar (permite re-executar o script).
drop policy if exists "acesso_demo" on companies;
drop policy if exists "acesso_demo" on documents;
drop policy if exists "acesso_demo" on renewals;
drop policy if exists "acesso_demo" on app_users;
drop policy if exists "acesso_demo" on audit_log;
create policy "acesso_demo" on companies for all using (true) with check (true);
create policy "acesso_demo" on documents for all using (true) with check (true);
create policy "acesso_demo" on renewals  for all using (true) with check (true);
create policy "acesso_demo" on app_users for all using (true) with check (true);
create policy "acesso_demo" on audit_log for all using (true) with check (true);

-- Bucket para anexos (comprovativos digitalizados)
insert into storage.buckets (id, name, public)
values ('documentos', 'documentos', true)
on conflict (id) do nothing;

drop policy if exists "anexos_demo" on storage.objects;
create policy "anexos_demo" on storage.objects for all
using (bucket_id = 'documentos') with check (bucket_id = 'documentos');

-- Utilizadores de exemplo
insert into app_users (email, nome, role, pass) values
  ('amelia@mip.co.mz', 'Amélia Sitoe', 'gestor',  'gestor123'),
  ('carlos@mip.co.mz', 'Carlos Mavie', 'operador','rh123'),
  ('dina@mip.co.mz',   'Dina Langa',   'operador','conta123')
on conflict (email) do nothing;
