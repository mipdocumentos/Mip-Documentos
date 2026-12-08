-- 004: Criar/associar automaticamente perfis app_users para contas Supabase Auth.
-- Novos utilizadores recebem sempre o papel menos privilegiado (operador).
-- Perfis existentes com o mesmo email e auth_id ainda NULL são ligados sem
-- alterar o papel já atribuído pelo administrador.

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

-- Recriar para tornar a migration reexecutável.
drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute function public.handle_auth_user_profile();

-- Migração única para contas Auth já existentes antes da instalação do trigger.
-- Perfil encontrado por email mantém nome/papel; utilizadores sem perfil tornam-se operadores.
insert into public.app_users (auth_id, email, nome, role)
select u.id,
       lower(u.email),
       coalesce(
         nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
         nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
         nullif(split_part(u.email, '@', 1), ''),
         'Utilizador'
       ),
       'operador'
from auth.users u
where u.email is not null
on conflict (email) do update
  set auth_id = excluded.auth_id
  where public.app_users.auth_id is null;
