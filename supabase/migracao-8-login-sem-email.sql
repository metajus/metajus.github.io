-- MetaJus · Migração 8 · Acesso só com login e senha (sem e-mail), criado pelo administrador.
-- Por dentro o login vira "login@metajus.local" (endereço que não existe; nenhum e-mail é enviado).
-- Pode ser rodada mais de uma vez.

create extension if not exists pgcrypto with schema extensions;

create or replace function public.admin_criar_login(p_login text, p_nome text, p_senha text, p_setor text default 'Gabinete')
returns uuid
language plpgsql security definer
set search_path = public, extensions
as $$
declare
  v_login text := lower(trim(p_login));
  v_email text;
  v_id uuid := gen_random_uuid();
  v_nome text := coalesce(nullif(trim(p_nome), ''), lower(trim(p_login)));
  v_setor text := case when p_setor in ('Cartório','Gabinete','Híbrido') then p_setor else 'Gabinete' end;
begin
  if not public.eh_admin() then
    raise exception 'Somente o administrador pode criar acessos.';
  end if;
  if v_login !~ '^[a-z0-9._-]{3,40}$' then
    raise exception 'Login inválido: use de 3 a 40 letras, números ou ponto.';
  end if;
  if p_senha is null or length(p_senha) < 6 then
    raise exception 'A senha precisa ter pelo menos 6 caracteres.';
  end if;
  v_email := v_login || '@metajus.local';

  -- conta de login antiga que ficou sem perfil (perfil excluído): pode ser reaproveitada
  delete from auth.users u
   where lower(u.email) = v_email
     and not exists (select 1 from public.usuarios p where p.id = u.id);
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'Este login já existe. Escolha outro.';
  end if;

  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
          extensions.crypt(p_senha, extensions.gen_salt('bf', 10)), now(),
          '{"provider":"email","providers":["email"]}'::jsonb,
          jsonb_build_object('nome', v_nome, 'setor', v_setor, 'login', v_login),
          now(), now(), '', '', '', '');

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_id, v_id::text,
          jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
          'email', now(), now(), now());

  -- o gatilho de cadastro já criou o perfil como pendente; aqui ele já nasce aprovado
  insert into public.usuarios (id, nome, email, setor)
  values (v_id, v_nome, v_email, v_setor)
  on conflict (id) do nothing;
  update public.usuarios set status = 'aprovado', nome = v_nome, setor = v_setor where id = v_id;
  return v_id;
end;
$$;

create or replace function public.admin_excluir_login(usuario uuid)
returns void
language plpgsql security definer
set search_path = public
as $$
begin
  if not public.eh_admin() then
    raise exception 'Somente o administrador pode excluir acessos.';
  end if;
  if usuario = auth.uid() then
    raise exception 'Você não pode excluir o seu próprio acesso.';
  end if;
  if not exists (select 1 from auth.users where id = usuario and lower(email) like '%@metajus.local') then
    raise exception 'Este cadastro não é um acesso por login.';
  end if;
  delete from auth.users where id = usuario;  -- o perfil sai junto (on delete cascade)
end;
$$;

revoke all on function public.admin_criar_login(text, text, text, text) from public, anon;
revoke all on function public.admin_excluir_login(uuid) from public, anon;
grant execute on function public.admin_criar_login(text, text, text, text) to authenticated;
grant execute on function public.admin_excluir_login(uuid) to authenticated;
