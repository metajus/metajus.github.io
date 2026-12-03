-- =====================================================================
-- MetaJus — migração 6: Ponto (chegada e saída) — controle interno
-- Rodar no Supabase > SQL Editor. Pode rodar de novo sem problema.
--
-- Como funciona:
--  * O ponto só é aceito vindo de um "Terminal de Ponto" (o PC do fórum
--    que o administrador autorizou). O terminal guarda uma chave secreta;
--    aqui fica só o "resumo" (hash) dela.
--  * Cada servidor indicado pelo administrador cria um PIN de 4 dígitos
--    (guardado só como hash). Errou 5 vezes: bloqueia por 15 minutos.
--  * A hora registrada é a do servidor do banco (não a do computador).
--  * Extrato: só o administrador e quem ele marcar ("vê extratos",
--    ex.: chefe de secretaria). O servidor comum não lê as marcações.
-- LGPD: guarda só quem, entrada/saída, data/hora e qual terminal.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.ponto_config (
  usuario_id   uuid primary key references public.usuarios(id) on delete cascade,
  participa    boolean not null default false,
  ver_extrato  boolean not null default false,
  pin_hash     text,
  erros        int not null default 0,
  bloqueado_ate timestamptz
);

create table if not exists public.ponto_terminais (
  id            uuid primary key default gen_random_uuid(),
  nome          text not null,
  segredo_hash  text not null,
  ativo         boolean not null default true,
  criado_por    uuid default auth.uid() references public.usuarios(id) on delete set null,
  criado_em     timestamptz not null default now()
);

create table if not exists public.ponto_marcacoes (
  id           bigint generated always as identity primary key,
  usuario_id   uuid not null references public.usuarios(id) on delete cascade,
  tipo         text not null check (tipo in ('entrada','saida')),
  quando       timestamptz not null default now(),
  terminal_id  uuid references public.ponto_terminais(id) on delete set null
);
create index if not exists ponto_marcacoes_quando on public.ponto_marcacoes(quando);
create index if not exists ponto_marcacoes_usuario on public.ponto_marcacoes(usuario_id, quando);

-- Ninguém lê/escreve as tabelas direto: tudo passa pelas funções abaixo.
alter table public.ponto_config    enable row level security;
alter table public.ponto_terminais enable row level security;
alter table public.ponto_marcacoes enable row level security;
revoke all on public.ponto_config, public.ponto_terminais, public.ponto_marcacoes from anon, authenticated;

-- Quem pode ver extratos: administrador ou marcado como "vê extratos"
create or replace function public.ponto_pode_ver() returns boolean
language sql stable security definer set search_path = public as $$
  select public.eh_admin() or exists (
    select 1 from public.ponto_config c join public.usuarios u on u.id = c.usuario_id
    where c.usuario_id = auth.uid() and c.ver_extrato and u.status = 'aprovado');
$$;

-- Confere a chave do terminal (devolve true se o terminal existe, está ativo e a chave bate)
create or replace function public.ponto_terminal_ok(term uuid, segredo text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from public.ponto_terminais t
                 where t.id = term and t.ativo and t.segredo_hash = crypt(segredo, t.segredo_hash));
$$;

-- ---------- Terminal (sem login): lista de nomes e bater o ponto ----------
create or replace function public.ponto_participantes(term uuid, segredo text)
returns table (id uuid, nome text, tem_pin boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ponto_terminal_ok(term, segredo) then
    raise exception 'Este aparelho não está autorizado como Terminal de Ponto.';
  end if;
  return query
    select u.id, u.nome, (c.pin_hash is not null)
    from public.ponto_config c join public.usuarios u on u.id = c.usuario_id
    where c.participa and u.status = 'aprovado'
    order by u.nome;
end $$;

create or replace function public.ponto_bater(term uuid, segredo text, usuario uuid, pin text, tipo text)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare c public.ponto_config; v_nome text; v_ult timestamptz; v_quando timestamptz;
begin
  if not public.ponto_terminal_ok(term, segredo) then
    raise exception 'Este aparelho não está autorizado como Terminal de Ponto.';
  end if;
  if tipo not in ('entrada','saida') then raise exception 'Escolha Entrada ou Saída.'; end if;
  select * into c from public.ponto_config where usuario_id = usuario for update;
  select u.nome into v_nome from public.usuarios u where u.id = usuario and u.status = 'aprovado';
  if c.usuario_id is null or not c.participa or v_nome is null then
    raise exception 'Servidor não está no ponto.';
  end if;
  if c.pin_hash is null then
    raise exception 'Você ainda não criou seu PIN. Crie no app, em "Minha conta".';
  end if;
  if c.bloqueado_ate is not null and c.bloqueado_ate > now() then
    raise exception 'PIN bloqueado por muitas tentativas. Tente de novo às %.',
      to_char(c.bloqueado_ate at time zone 'America/Maceio', 'HH24:MI');
  end if;
  if c.pin_hash <> crypt(coalesce(pin, ''), c.pin_hash) then
    update public.ponto_config
       set erros = c.erros + 1,
           bloqueado_ate = case when c.erros + 1 >= 5 then now() + interval '15 minutes' else null end
     where usuario_id = usuario;
    return jsonb_build_object('ok', false, 'erro',
      case when c.erros + 1 >= 5 then 'PIN errado. Bloqueado por 15 minutos.'
           else 'PIN errado. Tentativas restantes: ' || (5 - c.erros - 1) end);
  end if;
  update public.ponto_config set erros = 0, bloqueado_ate = null where usuario_id = usuario;
  -- evita marcação repetida (mesmo tipo em menos de 2 minutos)
  select max(m.quando) into v_ult from public.ponto_marcacoes m
   where m.usuario_id = usuario and m.tipo = ponto_bater.tipo and m.quando > now() - interval '2 minutes';
  if v_ult is not null then
    return jsonb_build_object('ok', true, 'nome', v_nome, 'tipo', tipo, 'quando', v_ult, 'repetido', true);
  end if;
  insert into public.ponto_marcacoes (usuario_id, tipo, terminal_id) values (usuario, tipo, term)
  returning quando into v_quando;
  return jsonb_build_object('ok', true, 'nome', v_nome, 'tipo', tipo, 'quando', v_quando);
end $$;

-- Sugestão de Entrada/Saída: última marcação de hoje do servidor (só no terminal autorizado)
create or replace function public.ponto_ultima_hoje(term uuid, segredo text, usuario uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare v text;
begin
  if not public.ponto_terminal_ok(term, segredo) then return null; end if;
  select m.tipo into v from public.ponto_marcacoes m
   where m.usuario_id = usuario
     and (m.quando at time zone 'America/Maceio')::date = (now() at time zone 'America/Maceio')::date
   order by m.quando desc limit 1;
  return v;
end $$;

-- ---------- Servidor logado: situação e PIN ----------
create or replace function public.ponto_meu_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'participa', coalesce((select c.participa from public.ponto_config c where c.usuario_id = auth.uid()), false),
    'tem_pin', coalesce((select c.pin_hash is not null from public.ponto_config c where c.usuario_id = auth.uid()), false),
    'ver_extrato', public.ponto_pode_ver());
$$;

create or replace function public.ponto_definir_pin(pin text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.eh_aprovado() then raise exception 'Sem permissão.'; end if;
  if pin !~ '^[0-9]{4}$' then raise exception 'O PIN precisa ter 4 números.'; end if;
  if not exists (select 1 from public.ponto_config where usuario_id = auth.uid() and participa) then
    raise exception 'Você não está no ponto. Fale com o administrador.';
  end if;
  update public.ponto_config set pin_hash = crypt(pin, gen_salt('bf')), erros = 0, bloqueado_ate = null
   where usuario_id = auth.uid();
end $$;

-- ---------- Administrador ----------
create or replace function public.ponto_criar_terminal(nome text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare v_segredo text := encode(gen_random_bytes(24), 'hex'); v_id uuid;
begin
  if not public.eh_admin() then raise exception 'Somente o administrador.'; end if;
  insert into public.ponto_terminais (nome, segredo_hash)
  values (left(coalesce(nullif(trim(nome), ''), 'Terminal de Ponto'), 60), crypt(v_segredo, gen_salt('bf')))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'segredo', v_segredo);
end $$;

create or replace function public.ponto_listar_terminais()
returns table (id uuid, nome text, ativo boolean, criado_em timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Somente o administrador.'; end if;
  return query select t.id, t.nome, t.ativo, t.criado_em from public.ponto_terminais t order by t.criado_em desc;
end $$;

create or replace function public.ponto_desativar_terminal(term uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Somente o administrador.'; end if;
  update public.ponto_terminais set ativo = false where id = term;
end $$;

create or replace function public.ponto_listar_config()
returns table (usuario_id uuid, participa boolean, ver_extrato boolean, tem_pin boolean, bloqueado boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Somente o administrador.'; end if;
  return query select c.usuario_id, c.participa, c.ver_extrato, (c.pin_hash is not null),
                      (c.bloqueado_ate is not null and c.bloqueado_ate > now())
               from public.ponto_config c;
end $$;

create or replace function public.ponto_salvar_config(usuario uuid, participa boolean, ver_extrato boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Somente o administrador.'; end if;
  insert into public.ponto_config (usuario_id, participa, ver_extrato)
  values (usuario, coalesce(participa, false), coalesce(ver_extrato, false))
  on conflict (usuario_id) do update set participa = excluded.participa, ver_extrato = excluded.ver_extrato;
end $$;

create or replace function public.ponto_zerar_pin(usuario uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_admin() then raise exception 'Somente o administrador.'; end if;
  update public.ponto_config set pin_hash = null, erros = 0, bloqueado_ate = null where usuario_id = usuario;
end $$;

-- Extrato (administrador e quem "vê extratos")
create or replace function public.ponto_extrato(de date, ate date)
returns table (usuario_id uuid, nome text, tipo text, quando timestamptz, terminal text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.ponto_pode_ver() then raise exception 'Somente o administrador e a chefia podem ver o ponto.'; end if;
  return query
    select m.usuario_id, u.nome, m.tipo, m.quando, t.nome
    from public.ponto_marcacoes m
    join public.usuarios u on u.id = m.usuario_id
    left join public.ponto_terminais t on t.id = m.terminal_id
    where (m.quando at time zone 'America/Maceio')::date between de and ate
    order by u.nome, m.quando;
end $$;

-- Permissões: o terminal funciona sem login (anon), só com a chave do PC
revoke all on function public.ponto_terminal_ok(uuid, text) from public, anon, authenticated;
grant execute on function public.ponto_participantes(uuid, text) to anon, authenticated;
grant execute on function public.ponto_bater(uuid, text, uuid, text, text) to anon, authenticated;
grant execute on function public.ponto_ultima_hoje(uuid, text, uuid) to anon, authenticated;
grant execute on function public.ponto_meu_status() to authenticated;
grant execute on function public.ponto_definir_pin(text) to authenticated;
grant execute on function public.ponto_criar_terminal(text) to authenticated;
grant execute on function public.ponto_listar_terminais() to authenticated;
grant execute on function public.ponto_desativar_terminal(uuid) to authenticated;
grant execute on function public.ponto_listar_config() to authenticated;
grant execute on function public.ponto_salvar_config(uuid, boolean, boolean) to authenticated;
grant execute on function public.ponto_zerar_pin(uuid) to authenticated;
grant execute on function public.ponto_extrato(date, date) to authenticated;
revoke execute on function public.ponto_pode_ver() from anon;
