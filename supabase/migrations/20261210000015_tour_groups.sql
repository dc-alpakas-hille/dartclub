-- Gruppeneinteilung nach dem Auslosen von Hand ändern (Spieler verschieben oder tauschen).
-- Gruppenspiele werden ab dann über das Spielerpaar gefunden (config.pk), damit Ergebnisse gültig bleiben.
-- Ob der Wechsel erlaubt ist (noch kein gewertetes Gruppenspiel, K.-o. nicht begonnen), prüft die App vorher.
create or replace function public.tour_groups(p_tour uuid, p_fixed jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tournaments;
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  select * into t from public.tournaments where id = p_tour and not deleted for update;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  if t.config->>'fmt' <> 'grp' or jsonb_typeof(p_fixed) <> 'array' then
    raise exception 'Nur bei Gruppen möglich' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.tournament_results where tournament_id = p_tour and match_key like 'k%' and la is not null) then
    raise exception 'Die K.-o.-Runde hat schon begonnen' using errcode = 'P0001';
  end if;
  update public.tournaments set config = config || jsonb_build_object('fixed', p_fixed, 'pk', true) where id = p_tour;
end $$;
revoke execute on function public.tour_groups(uuid, jsonb) from public, anon;
grant execute on function public.tour_groups(uuid, jsonb) to authenticated, service_role;
