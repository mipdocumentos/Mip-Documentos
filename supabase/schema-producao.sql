-- ============================================================
-- MIP DOCUMENTOS — PRODUÇÃO (script único para SQL Editor)
-- Autenticação real (Supabase Auth) + permissões apertadas (RLS)
-- Equivalente às 3 migrations em supabase/migrations/
-- Pode ser executado várias vezes sem erro (idempotente).
-- ============================================================

-- ---------- 1. TABELAS ----------
create table if not exists companies (
  id bigint generated always as identity primary key,
  nome text not null,
  nuit text,
  cont text,
  loc text,
  created_at timestamptz not null default now()
);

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

create table if not exists app_users (
  id bigint generated always as identity primary key,
  auth_id uuid references auth.users(id) on delete cascade,
  email text not null unique,
  nome text not null,
  role text not null default 'operador' check (role in ('gestor','operador'))
);

create unique index if not exists app_users_auth_id_uidx
  on app_users (auth_id)
  where auth_id is not null;

create table if not exists audit_log (
  id bigint generated always as identity primary key,
  quem text,
  papel text,
  acao text not null,
  detalhe text,
  created_at timestamptz not null default now()
);

-- Migração de instalações anteriores (versão demo)
alter table app_users drop column if exists pass;
alter table app_users
  add column if not exists auth_id uuid references auth.users(id) on delete cascade;

-- ---------- 2. FUNÇÃO is_gestor() ----------
create or replace function is_gestor() returns boolean
language sql security definer stable
set search_path = public
as $$
  select exists(
    select 1 from app_users
    where auth_id = auth.uid() and role = 'gestor'
  );
$$;

-- ---------- 3. RLS ----------
alter table companies  enable row level security;
alter table documents  enable row level security;
alter table renewals   enable row level security;
alter table app_users  enable row level security;
alter table audit_log  enable row level security;

drop policy if exists "acesso_demo"    on companies;
drop policy if exists "ler"            on companies;
drop policy if exists "inserir"        on companies;
drop policy if exists "editar"         on companies;
drop policy if exists "apagar"         on companies;

drop policy if exists "acesso_demo"    on documents;
drop policy if exists "ler"            on documents;
drop policy if exists "inserir"        on documents;
drop policy if exists "editar"         on documents;
drop policy if exists "apagar"         on documents;

drop policy if exists "acesso_demo"    on renewals;
drop policy if exists "ler"            on renewals;
drop policy if exists "inserir"        on renewals;
drop policy if exists "editar"         on renewals;
drop policy if exists "apagar"         on renewals;

drop policy if exists "acesso_demo"    on app_users;
drop policy if exists "perfil_proprio" on app_users;

drop policy if exists "acesso_demo"    on audit_log;
drop policy if exists "ler"            on audit_log;
drop policy if exists "inserir"        on audit_log;

create policy "ler"     on companies for select to authenticated using (true);
create policy "inserir" on companies for insert to authenticated with check (true);
create policy "editar"  on companies for update to authenticated using (true) with check (true);
create policy "apagar"  on companies for delete to authenticated using (is_gestor());

create policy "ler"     on documents for select to authenticated using (true);
create policy "inserir" on documents for insert to authenticated with check (true);
create policy "editar"  on documents for update to authenticated using (true) with check (true);
create policy "apagar"  on documents for delete to authenticated using (is_gestor());

create policy "ler"     on renewals for select to authenticated using (true);
create policy "inserir" on renewals for insert to authenticated with check (true);
create policy "editar"  on renewals for update to authenticated using (true) with check (true);
create policy "apagar"  on renewals for delete to authenticated using (is_gestor());

create policy "perfil_proprio" on app_users for select to authenticated
  using (auth_id = auth.uid());

create policy "ler"     on audit_log for select to authenticated using (true);
create policy "inserir" on audit_log for insert to authenticated with check (true);

-- ---------- 4. STORAGE ----------
insert into storage.buckets (id, name, public)
values ('documentos', 'documentos', true)
on conflict (id) do nothing;

drop policy if exists "anexos_demo"       on storage.objects;
drop policy if exists "anexos_ler"        on storage.objects;
drop policy if exists "anexos_enviar"     on storage.objects;
drop policy if exists "anexos_actualizar" on storage.objects;
drop policy if exists "anexos_apagar"     on storage.objects;

create policy "anexos_ler"
  on storage.objects for select to authenticated
  using (bucket_id = 'documentos');

create policy "anexos_enviar"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos');

-- Substituir um anexo (re-upload no mesmo caminho): apenas gestores.
create policy "anexos_actualizar"
  on storage.objects for update to authenticated
  using (bucket_id = 'documentos' and is_gestor())
  with check (bucket_id = 'documentos' and is_gestor());

create policy "anexos_apagar"
  on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and is_gestor());

-- ============================================================
-- CRIAR UTILIZADORES (fazer DEPOIS de criar as contas em
-- Authentication → Users → Add User):
--
-- insert into app_users (auth_id, email, nome, role)
-- values ('UUID-DO-UTILIZADOR', 'amelia@mip.co.mz', 'Amélia Sitoe', 'gestor');
-- ============================================================

-- ---------- 5. PERFIS AUTOMÁTICOS PARA SUPABASE AUTH ----------
-- Novas contas recebem papel operador; perfis sem auth_id associados por email.
create or replace function public.handle_auth_user_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_name text;
begin
  profile_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Utilizador'
  );
  if new.email is not null then
    insert into public.app_users (auth_id, email, nome, role)
    values (new.id, lower(new.email), profile_name, 'operador')
    on conflict (email) do update
      set auth_id = excluded.auth_id
      where public.app_users.auth_id is null;
  end if;
  return new;
end;
$$;
revoke all on function public.handle_auth_user_profile() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_auth_user_profile();

insert into public.app_users (auth_id, email, nome, role)
select u.id, lower(u.email),
       coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
                nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
                nullif(split_part(u.email, '@', 1), ''), 'Utilizador'),
       'operador'
from auth.users u
where u.email is not null
on conflict (email) do update
  set auth_id = excluded.auth_id
  where public.app_users.auth_id is null;

-- ============================================================
-- 6. INTEGRAÇÃO WHATSAPP (bot do grupo da empresa)
-- Equivalente a supabase/migrations/20261209000100_whatsapp_bot.sql
-- ============================================================
create table if not exists whatsapp_avisos (
  documento_id bigint primary key references documents(id) on delete cascade,
  vencimento date,
  estado text not null check (estado in ('red','orange','yellow','green')),
  chave text,
  ultimo_aviso_em timestamptz,
  actualizado_em timestamptz not null default now()
);

create table if not exists whatsapp_envios (
  id bigint generated always as identity primary key,
  tipo text not null,
  grupo_jid text,
  referencia text,
  mensagem text,
  contagem_vermelho integer,
  contagem_laranja integer,
  contagem_amarelo integer,
  enviado_em timestamptz not null default now(),
  erro text
);
create index if not exists whatsapp_envios_tipo_idx on whatsapp_envios(tipo, enviado_em desc);

create table if not exists whatsapp_pedidos (
  id bigint generated always as identity primary key,
  tipo text not null check (tipo in ('documento_criado','documento_actualizado','documento_renovado','resumo','actividade')),
  documento_id bigint references documents(id) on delete cascade,
  autor text,
  origem text default 'painel',
  dados jsonb not null default '{}'::jsonb,
  referencia text,
  processado_em timestamptz,
  erro text,
  created_at timestamptz not null default now()
);
create index if not exists whatsapp_pedidos_pendentes_idx
  on whatsapp_pedidos(created_at)
  where processado_em is null;

create table if not exists whatsapp_grupos (
  id bigint generated always as identity primary key,
  jid text not null unique,
  nome text,
  activo boolean not null default true,
  hora_alerta integer not null default 8 check (hora_alerta between 0 and 23),
  ultima_deteccao_em timestamptz,
  created_at timestamptz not null default now()
);

-- Instalações anteriores: acrescenta a coluna sem perder dados.
alter table whatsapp_grupos add column if not exists ultima_deteccao_em timestamptz;

alter table whatsapp_avisos  enable row level security;
alter table whatsapp_envios  enable row level security;
alter table whatsapp_pedidos enable row level security;
alter table whatsapp_grupos  enable row level security;

drop policy if exists "whatsapp_avisos_ler"    on whatsapp_avisos;
drop policy if exists "whatsapp_envios_ler"    on whatsapp_envios;
drop policy if exists "whatsapp_grupos_ler"    on whatsapp_grupos;
drop policy if exists "whatsapp_pedidos_ler"   on whatsapp_pedidos;
drop policy if exists "whatsapp_pedidos_criar" on whatsapp_pedidos;
drop policy if exists "whatsapp_pedidos_apagar" on whatsapp_pedidos;

create policy "whatsapp_avisos_ler"  on whatsapp_avisos for select to authenticated using (true);
create policy "whatsapp_envios_ler"  on whatsapp_envios for select to authenticated using (true);
create policy "whatsapp_grupos_ler"  on whatsapp_grupos for select to authenticated using (true);
create policy "whatsapp_pedidos_ler" on whatsapp_pedidos for select to authenticated using (true);
create policy "whatsapp_pedidos_criar" on whatsapp_pedidos for insert to authenticated
  with check (processado_em is null and erro is null);
create policy "whatsapp_pedidos_apagar" on whatsapp_pedidos for delete to authenticated using (is_gestor());

create or replace function public.notificar_whatsapp_documento()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tipo_pedido text;
begin
  if tg_op = 'INSERT' then
    insert into public.whatsapp_pedidos (tipo, documento_id, autor, origem, dados)
    values ('documento_criado', new.id,
      coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'email',
      'base de dados',
      jsonb_build_object('vencimento', new.val, 'tipo', new.tipo));
    return new;
  end if;

  if tg_op = 'UPDATE' and (
       new.val is distinct from old.val
       or new.valor is distinct from old.valor
       or new.tipo is distinct from old.tipo
       or new.anexo is distinct from old.anexo) then
    tipo_pedido := case when new.val is distinct from old.val then 'documento_renovado' else 'documento_actualizado' end;
    insert into public.whatsapp_pedidos (tipo, documento_id, autor, origem, dados)
    values (tipo_pedido, new.id,
      coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'email',
      'base de dados',
      jsonb_build_object('vencimento_anterior', old.val, 'vencimento_novo', new.val,
                         'valor_anterior', old.valor, 'valor_novo', new.valor));
  end if;
  return new;
end;
$$;
revoke all on function public.notificar_whatsapp_documento() from public, anon, authenticated;

drop trigger if exists on_documents_whatsapp on documents;
create trigger on_documents_whatsapp
  after insert or update on documents
  for each row execute function public.notificar_whatsapp_documento();

create or replace function public.pedir_relatorio_whatsapp(
  p_tipo text,
  p_documento_id bigint default null,
  p_dados jsonb default '{}'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  novo_id bigint;
  nome_autor text;
begin
  if p_tipo not in ('documento_criado','documento_actualizado','documento_renovado','resumo','actividade') then
    raise exception 'Tipo de pedido inválido: %', p_tipo;
  end if;
  select coalesce(nome, email) into nome_autor from public.app_users where auth_id = auth.uid();
  insert into public.whatsapp_pedidos (tipo, documento_id, autor, origem, dados)
  values (p_tipo, p_documento_id, coalesce(nome_autor, 'aplicação'), 'painel', coalesce(p_dados, '{}'::jsonb))
  returning id into novo_id;
  return novo_id;
end;
$$;
revoke all on function public.pedir_relatorio_whatsapp(text, bigint, jsonb) from public, anon;
grant execute on function public.pedir_relatorio_whatsapp(text, bigint, jsonb) to authenticated;

