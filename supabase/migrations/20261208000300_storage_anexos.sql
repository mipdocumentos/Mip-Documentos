-- 003: Bucket de anexos (Storage)
-- Depende de is_gestor() criada na migration 002.
-- Idempotente.

insert into storage.buckets (id, name, public)
values ('documentos', 'documentos', true)
on conflict (id) do nothing;

-- Remover políticas antigas e as de produção (para recriar sem erro)
drop policy if exists "anexos_demo"       on storage.objects;
drop policy if exists "anexos_ler"        on storage.objects;
drop policy if exists "anexos_enviar"     on storage.objects;
drop policy if exists "anexos_actualizar" on storage.objects;
drop policy if exists "anexos_apagar"     on storage.objects;

-- Ler anexos: público (links de download funcionam sem login)
create policy "anexos_ler"
  on storage.objects for select to authenticated
  using (bucket_id = 'documentos');

-- Enviar: apenas utilizadores autenticados
create policy "anexos_enviar"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos');

-- Apagar: apenas gestores
-- Substituir um anexo (re-upload no mesmo caminho): apenas gestores.
create policy "anexos_actualizar"
  on storage.objects for update to authenticated
  using (bucket_id = 'documentos' and is_gestor())
  with check (bucket_id = 'documentos' and is_gestor());

create policy "anexos_apagar"
  on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and is_gestor());
