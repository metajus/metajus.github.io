-- MetaJus · Migração 10 · Cargos, Diligências do Balcão, Atendimento com o Magistrado e avisos no celular
-- Pode ser rodada mais de uma vez.

-- ---------------------------------------------------------------------
-- 1. CARGO e configurações de quem recebe (Gabinete)
-- ---------------------------------------------------------------------
alter table public.usuarios add column if not exists cargo text;
alter table public.usuarios add column if not exists cargo_pedido text;
alter table public.usuarios add column if not exists areas text[] not null default '{}';
alter table public.usuarios add column if not exists aceita_parte boolean not null default true;

-- Cargos que dão acesso a funções exclusivas: só valem depois que o administrador confirma.
create or replace function public.cargo_restrito(c text) returns boolean
language sql immutable as $$ select c in ('Magistrado(a)', 'Chefe de Secretaria') $$;

create or replace function public.cargo_valido(c text) returns boolean
language sql immutable as $$
  select c in ('Magistrado(a)', 'Chefe de Secretaria', 'Analista Judiciário', 'Técnico Judiciário',
               'Assessor(a)', 'Estagiário(a)', 'Cedido(a)', 'Outro')
$$;

-- Cadastro novo: guarda o cargo escolhido (Magistrado/Chefe ficam aguardando confirmação)
create or replace function public.criar_perfil_novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_setor text := m->>'setor';
  v_cargo text := m->>'cargo';
  v_esp text[];
  v_seq int[];
begin
  if v_setor is null or v_setor not in ('Cartório','Gabinete','Híbrido') then
    v_setor := 'Cartório';
  end if;
  if not coalesce(public.cargo_valido(v_cargo), false) then v_cargo := null; end if;

  select coalesce(array_agg(e), '{}') into v_esp
  from jsonb_array_elements_text(case when jsonb_typeof(m->'especialidades') = 'array'
                                      then m->'especialidades' else '[]'::jsonb end) e
  where e in ('Geral','Réu Preso','Saúde','SEEU');
  if array_length(v_esp, 1) is null then v_esp := '{Geral}'; end if;

  select coalesce(array_agg(distinct s::int), '{}') into v_seq
  from jsonb_array_elements_text(case when jsonb_typeof(m->'sequenciais') = 'array'
                                      then m->'sequenciais' else '[]'::jsonb end) s
  where s ~ '^[0-9]$';

  insert into public.usuarios (id, nome, email, setor, especialidades, sequenciais, cargo, cargo_pedido)
  values (new.id,
          coalesce(nullif(trim(m->>'nome'), ''), split_part(new.email, '@', 1)),
          new.email, v_setor, v_esp, v_seq,
          case when public.cargo_restrito(v_cargo) then null else v_cargo end,
          case when public.cargo_restrito(v_cargo) then v_cargo else null end)
  on conflict (id) do nothing;
  return new;
end $$;

-- O próprio servidor informa o cargo (para quem já tinha cadastro).
create or replace function public.definir_meu_cargo(c text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_aprovado() then raise exception 'Sem permissão para esta ação.'; end if;
  if not coalesce(public.cargo_valido(c), false) then raise exception 'Cargo inválido.'; end if;
  if public.cargo_restrito(c) then
    update public.usuarios set cargo_pedido = c where id = auth.uid() and coalesce(cargo, '') <> c;
  else
    update public.usuarios set cargo = c, cargo_pedido = null where id = auth.uid();
  end if;
end $$;

-- Magistrado: aceita ou não pedidos de parte sem advogado
create or replace function public.definir_aceita_parte(b boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_aprovado() then raise exception 'Sem permissão para esta ação.'; end if;
  update public.usuarios set aceita_parte = coalesce(b, true) where id = auth.uid();
end $$;

grant execute on function public.cargo_restrito(text), public.cargo_valido(text),
  public.definir_meu_cargo(text), public.definir_aceita_parte(boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 2. PEDIDOS DO BALCÃO (diligências, atendimento com o magistrado, mensagens)
-- ---------------------------------------------------------------------
create table if not exists public.balcao_pedidos (
  id               bigserial primary key,
  tipo             text not null check (tipo in ('diligencia','magistrado','mensagem')),
  numero           text check (char_length(numero) <= 40),
  assunto          text not null check (char_length(assunto) <= 80),
  solicitante_tipo text check (solicitante_tipo in ('Advogado(a)','Parte sem advogado','Outro')),
  solicitante_nome text check (char_length(solicitante_nome) <= 120),
  solicitante_oab  text check (char_length(solicitante_oab) <= 30),
  observacao       text check (char_length(observacao) <= 600),
  destino          text not null check (destino in ('Cartório','Gabinete','Magistrado','Equipe')),
  sequencial       int,
  area             text check (char_length(area) <= 80),
  destinatarios    uuid[] not null default '{}',
  autor_id         uuid not null default auth.uid() references public.usuarios(id) on delete cascade,
  status           text not null default 'pendente'
                   check (status in ('pendente','andamento','cumprida','recusada','cancelada')),
  resposta         text check (char_length(resposta) <= 600),
  respondido_por   uuid references public.usuarios(id) on delete set null,
  respondido_em    timestamptz,
  historico        jsonb not null default '[]'::jsonb,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create index if not exists balcao_pedidos_criado on public.balcao_pedidos (criado_em desc);
-- (se a tabela já existia de uma versão anterior desta migração, atualiza a regra do destino)
alter table public.balcao_pedidos drop constraint if exists balcao_pedidos_destino_check;
alter table public.balcao_pedidos add constraint balcao_pedidos_destino_check
  check (destino in ('Cartório','Gabinete','Magistrado','Equipe'));
alter table public.balcao_pedidos enable row level security;

drop policy if exists balcao_ver on public.balcao_pedidos;
create policy balcao_ver on public.balcao_pedidos for select using (public.eh_aprovado());
drop policy if exists balcao_criar on public.balcao_pedidos;
create policy balcao_criar on public.balcao_pedidos for insert
  with check (public.eh_aprovado() and autor_id = auth.uid() and status = 'pendente'
              and historico = '[]'::jsonb and resposta is null and respondido_por is null
              -- mensagem à equipe: só chefe de secretaria, magistrado ou administrador
              and (destino <> 'Equipe' or exists (select 1 from public.usuarios u where u.id = auth.uid()
                   and (u.role = 'admin' or u.cargo in ('Chefe de Secretaria', 'Magistrado(a)')))));
drop policy if exists balcao_excluir on public.balcao_pedidos;
create policy balcao_excluir on public.balcao_pedidos for delete using (public.eh_admin());
-- (sem política de UPDATE: respostas só pela função responder_pedido, que guarda o histórico)

grant select, insert, delete on public.balcao_pedidos to authenticated;
grant usage, select on sequence public.balcao_pedidos_id_seq to authenticated;

-- Responder / mudar a situação de um pedido (fica tudo no histórico)
create or replace function public.responder_pedido(p_id bigint, p_status text, p_texto text default null)
returns public.balcao_pedidos
language plpgsql security definer set search_path = public as $$
declare
  r public.balcao_pedidos;
  eu public.usuarios;
  pode boolean;
  v_txt text := nullif(left(trim(coalesce(p_texto, '')), 600), '');
begin
  select * into eu from public.usuarios where id = auth.uid() and status = 'aprovado';
  if eu.id is null then raise exception 'Sem permissão para esta ação.'; end if;
  select * into r from public.balcao_pedidos where id = p_id for update;
  if r.id is null then raise exception 'Pedido não encontrado.'; end if;
  if p_status not in ('pendente','andamento','cumprida','recusada','cancelada') then
    raise exception 'Situação inválida.';
  end if;

  if p_status = 'cancelada' then
    pode := coalesce(r.autor_id = eu.id or eu.role = 'admin', false);
  elsif r.destino = 'Equipe' then
    -- mensagem à equipe: cada destinatário marca "Ciente" (uma vez)
    pode := eu.id = any (r.destinatarios)
         or (cardinality(r.destinatarios) = 0 and coalesce(eu.cargo, '') <> 'Magistrado(a)' and eu.id <> r.autor_id);
    if pode and exists (select 1 from jsonb_array_elements(r.historico) h where h->>'por' = eu.id::text) then
      raise exception 'Você já marcou ciente nesta mensagem.';
    end if;
    if pode then
      update public.balcao_pedidos set
        historico = historico || jsonb_build_array(jsonb_build_object('em', now(), 'por', eu.id, 'status', 'ciente', 'texto', coalesce(v_txt, 'Ciente'))),
        atualizado_em = now()
      where id = p_id returning * into r;
      -- todos os marcados deram ciente: a mensagem fica concluída
      if cardinality(r.destinatarios) > 0 and (select count(distinct h->>'por') from jsonb_array_elements(r.historico) h
           where (h->>'por')::uuid = any (r.destinatarios)) >= cardinality(r.destinatarios) then
        update public.balcao_pedidos set status = 'cumprida' where id = p_id returning * into r;
      elsif r.status = 'pendente' then
        update public.balcao_pedidos set status = 'andamento' where id = p_id returning * into r;
      end if;
      return r;
    end if;
  else
    pode := coalesce(eu.role = 'admin', false)
         or coalesce(eu.cargo = 'Chefe de Secretaria', false)
         or eu.id = any (r.destinatarios)
         or (cardinality(r.destinatarios) = 0 and r.destino in ('Cartório','Gabinete')
             and coalesce(eu.cargo, '') <> 'Magistrado(a)'
             and (eu.setor = r.destino or eu.setor = 'Híbrido'))
         or (r.autor_id = eu.id and p_status = 'pendente');
    pode := coalesce(pode, false);
  end if;
  if not pode then raise exception 'Sem permissão para esta ação.'; end if;

  update public.balcao_pedidos set
    status = p_status,
    resposta = coalesce(v_txt, case when p_status = 'pendente' then null else resposta end),
    respondido_por = eu.id,
    respondido_em = now(),
    atualizado_em = now(),
    historico = historico || jsonb_build_array(jsonb_build_object(
      'em', now(), 'por', eu.id, 'status', p_status, 'texto', v_txt))
  where id = p_id
  returning * into r;
  return r;
end $$;
grant execute on function public.responder_pedido(bigint, text, text) to authenticated;

-- Extrato guardado por 2 anos
delete from public.balcao_pedidos where criado_em < now() - interval '2 years';

-- ---------------------------------------------------------------------
-- 3. AVISOS NO CELULAR (Web Push)
-- ---------------------------------------------------------------------
-- Aparelhos que aceitaram receber avisos (cada pessoa só vê e apaga os seus)
create table if not exists public.push_inscricoes (
  endpoint    text primary key check (char_length(endpoint) <= 1000),
  usuario_id  uuid not null default auth.uid() references public.usuarios(id) on delete cascade,
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  aparelho    text check (char_length(aparelho) <= 200),
  criado_em   timestamptz not null default now()
);
alter table public.push_inscricoes enable row level security;
drop policy if exists push_ver on public.push_inscricoes;
create policy push_ver on public.push_inscricoes for select using (usuario_id = auth.uid());
drop policy if exists push_criar on public.push_inscricoes;
create policy push_criar on public.push_inscricoes for insert
  with check (public.eh_aprovado() and usuario_id = auth.uid());
drop policy if exists push_trocar on public.push_inscricoes;
create policy push_trocar on public.push_inscricoes for update
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());
drop policy if exists push_apagar on public.push_inscricoes;
create policy push_apagar on public.push_inscricoes for delete using (usuario_id = auth.uid());
grant select, insert, update, delete on public.push_inscricoes to authenticated;

-- Chaves do "carimbo" dos avisos: criadas sozinhas pela função "avisar" do Supabase.
-- Sem nenhuma política: ninguém lê pelo app; só a própria função (lado do servidor).
create table if not exists public.push_config (
  id         int primary key check (id = 1),
  publica    text not null,
  privada    jsonb not null,
  criado_em  timestamptz not null default now()
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;
