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
