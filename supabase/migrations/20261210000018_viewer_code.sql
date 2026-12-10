-- Kurzer Zuschauer-Code (6 Ziffern) zum Eintippen am Fernseher; tauscht sich gegen den langen Zuschauer-Token.
-- Schutz gegen Durchprobieren: höchstens 20 Fehlversuche je 15 Minuten (vereinsweit).
insert into public.app_settings (key, value)
values ('viewer_code', to_jsonb(lpad((floor(random() * 1000000))::int::text, 6, '0')))
on conflict (key) do nothing;

create table if not exists public.viewer_attempts (at timestamptz not null default now());
alter table public.viewer_attempts enable row level security;
revoke all on public.viewer_attempts from public, anon, authenticated;

create or replace function public.viewer_code() returns text
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  return (select value #>> '{}' from public.app_settings where key = 'viewer_code');
end $$;
revoke execute on function public.viewer_code() from public, anon;
grant execute on function public.viewer_code() to authenticated, service_role;

-- Neu erzeugen erneuert Link und Code zusammen
create or replace function public.viewer_token(p_renew boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  if p_renew then
    update public.app_settings set value = to_jsonb(replace(gen_random_uuid()::text, '-', '')) where key = 'viewer_token';
    update public.app_settings set value = to_jsonb(lpad((floor(random() * 1000000))::int::text, 6, '0')) where key = 'viewer_code';
  end if;
  select value #>> '{}' into t from public.app_settings where key = 'viewer_token';
  return t;
end $$;

create or replace function public.viewer_redeem(p_code text) returns text
language plpgsql security definer set search_path = public as $$
begin
  delete from public.viewer_attempts where at < now() - interval '1 day';
  if (select count(*) from public.viewer_attempts where at > now() - interval '15 minutes') >= 20 then
    raise exception 'Zu viele Fehlversuche. Bitte in 15 Minuten nochmal versuchen.' using errcode = '42501';
  end if;
  if trim(coalesce(p_code, '')) = (select value #>> '{}' from public.app_settings where key = 'viewer_code') then
    return (select value #>> '{}' from public.app_settings where key = 'viewer_token');
  end if;
  -- kein raise: sonst würde der gezählte Fehlversuch mit zurückgerollt
  insert into public.viewer_attempts default values;
  return null;
end $$;
revoke execute on function public.viewer_redeem(text) from public;
grant execute on function public.viewer_redeem(text) to anon, authenticated, service_role;
