-- Kalender-Abo: geheimer Vereins-Token für die Kalenderadresse (ohne Anmeldung abrufbar)
insert into public.app_settings (key, value)
values ('calendar_token', to_jsonb(replace(gen_random_uuid()::text, '-', '')))
on conflict (key) do nothing;

-- Nur angemeldete Mitglieder sehen den Token; Admins können ihn neu erzeugen (alte Abos laufen dann ins Leere)
create or replace function public.calendar_token(p_renew boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.is_member() then raise exception 'keine Berechtigung' using errcode = '42501'; end if;
  if p_renew then
    if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
    update public.app_settings set value = to_jsonb(replace(gen_random_uuid()::text, '-', '')) where key = 'calendar_token';
  end if;
  select value #>> '{}' into t from public.app_settings where key = 'calendar_token';
  return t;
end $$;
revoke execute on function public.calendar_token(boolean) from public, anon;
grant execute on function public.calendar_token(boolean) to authenticated, service_role;
