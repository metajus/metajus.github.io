-- MetaJus · Migração 7 · O administrador define uma nova senha para um servidor
-- (atalho para quando o e-mail de "Esqueci a senha" não chega).
-- Pode ser rodada mais de uma vez.

create extension if not exists pgcrypto with schema extensions;

create or replace function public.admin_definir_senha(usuario uuid, nova text)
returns void
language plpgsql security definer
set search_path = public, extensions
as $$
begin
  if not public.eh_admin() then
    raise exception 'Somente o administrador pode definir senhas.';
  end if;
  if usuario = auth.uid() then
    raise exception 'Para a sua própria senha, use Minha conta.';
  end if;
  if nova is null or length(nova) < 6 then
    raise exception 'A senha precisa ter pelo menos 6 caracteres.';
  end if;
  if not exists (select 1 from public.usuarios where id = usuario) then
    raise exception 'Servidor não encontrado.';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(nova, extensions.gen_salt('bf', 10)),
         recovery_token = '',
         updated_at = now()
   where id = usuario;
  if not found then
    raise exception 'Conta de acesso não encontrada.';
  end if;
end;
$$;

revoke all on function public.admin_definir_senha(uuid, text) from public, anon;
grant execute on function public.admin_definir_senha(uuid, text) to authenticated;
