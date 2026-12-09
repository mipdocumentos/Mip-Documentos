-- 005: Integração WhatsApp do MIP DOCUMENTOS
-- Suporte ao bot que envia ao grupo da empresa os alertas de vencimento e os
-- relatórios de actualização de documentos.
-- Idempotente: pode ser executada várias vezes sem erro.

-- ============================================================
-- 1. ESTADO E HISTÓRICO DO BOT
-- ============================================================

-- Último estado conhecido de cada documento (evita repetir o mesmo aviso).
create table if not exists whatsapp_avisos (
  documento_id bigint primary key references documents(id) on delete cascade,
  vencimento date,
  estado text not null check (estado in ('red','orange','yellow','green')),
  chave text,
  ultimo_aviso_em timestamptz,
  actualizado_em timestamptz not null default now()
);

-- Histórico de mensagens enviadas ao grupo.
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

-- Fila de avisos instantâneos. O painel (browser) insere aqui; o bot envia.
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

-- Grupos autorizados (permite mais do que um grupo e configuração por grupo).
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

-- ============================================================
-- 2. SEGURANÇA (RLS)
-- ============================================================
-- Nenhuma destas tabelas é escrita directamente pelo browser, excepto
-- whatsapp_pedidos (insert por utilizadores autenticados). O bot usa a chave
-- service_role, que ignora RLS.
alter table whatsapp_avisos  enable row level security;
alter table whatsapp_envios  enable row level security;
alter table whatsapp_pedidos enable row level security;
alter table whatsapp_grupos  enable row level security;

drop policy if exists "whatsapp_avisos_ler"   on whatsapp_avisos;
drop policy if exists "whatsapp_envios_ler"   on whatsapp_envios;
drop policy if exists "whatsapp_grupos_ler"   on whatsapp_grupos;
drop policy if exists "whatsapp_pedidos_ler"  on whatsapp_pedidos;
drop policy if exists "whatsapp_pedidos_criar" on whatsapp_pedidos;
drop policy if exists "whatsapp_pedidos_apagar" on whatsapp_pedidos;

create policy "whatsapp_avisos_ler"
  on whatsapp_avisos for select to authenticated using (true);

create policy "whatsapp_envios_ler"
  on whatsapp_envios for select to authenticated using (true);

create policy "whatsapp_grupos_ler"
  on whatsapp_grupos for select to authenticated using (true);

-- Qualquer utilizador autenticado pode pedir um relatório para o grupo.
create policy "whatsapp_pedidos_ler"
  on whatsapp_pedidos for select to authenticated using (true);

create policy "whatsapp_pedidos_criar"
  on whatsapp_pedidos for insert to authenticated
  with check (processado_em is null and erro is null);

-- Só gestores podem limpar a fila.
create policy "whatsapp_pedidos_apagar"
  on whatsapp_pedidos for delete to authenticated using (is_gestor());

-- ============================================================
-- 3. RELATÓRIO AUTOMÁTICO AO ACTUALIZAR UM DOCUMENTO
-- ============================================================
-- Um trigger na base de dados garante que o grupo recebe o relatório mesmo
-- quando a alteração é feita fora da aplicação (SQL Editor, importações, API).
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
    tipo_pedido := 'documento_criado';
    insert into public.whatsapp_pedidos (tipo, documento_id, autor, origem, dados)
    values (
      tipo_pedido,
      new.id,
      coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'email',
      'base de dados',
      jsonb_build_object('vencimento', new.val, 'tipo', new.tipo)
    );
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Só interessa o que muda o estado do documento.
    if new.val is distinct from old.val
       or new.valor is distinct from old.valor
       or new.tipo is distinct from old.tipo
       or new.anexo is distinct from old.anexo then
      tipo_pedido := case when new.val is distinct from old.val then 'documento_renovado' else 'documento_actualizado' end;
      insert into public.whatsapp_pedidos (tipo, documento_id, autor, origem, dados)
      values (
        tipo_pedido,
        new.id,
        coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb ->> 'email',
        'base de dados',
        jsonb_build_object(
          'vencimento_anterior', old.val,
          'vencimento_novo', new.val,
          'valor_anterior', old.valor,
          'valor_novo', new.valor
        )
      );
    end if;
    return new;
  end if;

  return new;
end;
$$;

revoke all on function public.notificar_whatsapp_documento() from public, anon, authenticated;

drop trigger if exists on_documents_whatsapp on documents;
create trigger on_documents_whatsapp
  after insert or update on documents
  for each row execute function public.notificar_whatsapp_documento();

-- ============================================================
-- 4. PEDIDO DIRECTO A PARTIR DO PAINEL
-- ============================================================
-- A aplicação web pode chamar esta função em vez de inserir na tabela.
-- O autor é sempre o utilizador autenticado (não é aceite do cliente).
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

  select coalesce(nome, email) into nome_autor
  from public.app_users
  where auth_id = auth.uid();

  insert into public.whatsapp_pedidos (tipo, documento_id, autor, origem, dados)
  values (p_tipo, p_documento_id, coalesce(nome_autor, 'aplicação'), 'painel', coalesce(p_dados, '{}'::jsonb))
  returning id into novo_id;

  return novo_id;
end;
$$;

revoke all on function public.pedir_relatorio_whatsapp(text, bigint, jsonb) from public, anon;
grant execute on function public.pedir_relatorio_whatsapp(text, bigint, jsonb) to authenticated;

-- ============================================================
-- 5. CONFIGURAÇÃO INICIAL (opcional)
-- ============================================================
-- Depois de o bot estar ligado, registe aqui o JID do grupo (termina em @g.us):
--
-- insert into whatsapp_grupos (jid, nome, activo)
-- values ('1203630XXXXXXXXX@g.us', 'MIP — Documentos', true)
-- on conflict (jid) do update set activo = true;
