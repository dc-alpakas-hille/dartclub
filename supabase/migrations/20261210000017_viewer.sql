-- Zuschauer-Link: laufende Spiele ohne Anmeldung ansehen (z. B. Fernseher im Vereinsheim).
-- Geschützt durch einen geheimen Vereins-Token; liefert nur Live-Stände, Spielernamen der laufenden Spiele und Turniernamen.
insert into public.app_settings (key, value)
values ('viewer_token', to_jsonb(replace(gen_random_uuid()::text, '-', '')))
on conflict (key) do nothing;

create or replace function public.viewer_token(p_renew boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare t text;
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  if p_renew then
    update public.app_settings set value = to_jsonb(replace(gen_random_uuid()::text, '-', '')) where key = 'viewer_token';
  end if;
  select value #>> '{}' into t from public.app_settings where key = 'viewer_token';
  return t;
end $$;
revoke execute on function public.viewer_token(boolean) from public, anon;
grant execute on function public.viewer_token(boolean) to authenticated, service_role;

create or replace function public.viewer_live(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ok boolean; res jsonb;
begin
  select coalesce(p_token <> '' and value #>> '{}' = p_token, false) into ok from public.app_settings where key = 'viewer_token';
  if not coalesce(ok, false) then raise exception 'Zuschauer-Link ungültig' using errcode = '42501'; end if;
  with l as (
    select id, tournament_id, match_key, state, updated_at, started_at from public.live_games
    where updated_at > now() - interval '3 hours'
  )
  select jsonb_build_object(
    'live', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'tournament_id', tournament_id, 'match_key', match_key,
                       'state', state, 'updated_at', updated_at) order by started_at) from l), '[]'::jsonb),
    'names', coalesce((select jsonb_object_agg(p.id, p.name) from public.players p
                       where p.id::text in (select jsonb_array_elements_text(state->'pids') from l)), '{}'::jsonb),
    'tournaments', coalesce((select jsonb_object_agg(t.id, t.name) from public.tournaments t
                       where t.id in (select tournament_id from l)), '{}'::jsonb)
  ) into res;
  return res;
end $$;
revoke execute on function public.viewer_live(text) from public;
grant execute on function public.viewer_live(text) to anon, authenticated, service_role;
