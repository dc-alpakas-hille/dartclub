-- Laufendes Turnier: Teilnehmer zurückziehen (alle Spiele 0:x verloren) oder durch einen Ersatzspieler ersetzen.
-- Ergebnisse bleiben am Teilnehmerplatz, die Statistik beim jeweiligen Spieler. Jedes Mitglied (z. B. am Vereinstablet).
create or replace function public.tour_roster(p_tour uuid, p_withdrawn jsonb, p_subs jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare t public.tournaments;
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  select * into t from public.tournaments where id = p_tour and not deleted for update;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  if jsonb_typeof(coalesce(p_withdrawn, '[]')) <> 'array' or jsonb_typeof(coalesce(p_subs, '{}')) <> 'object' then
    raise exception 'Ungültige Angaben' using errcode = 'P0001';
  end if;
  if exists (select 1 from jsonb_each_text(coalesce(p_subs, '{}')) x
              where not exists (select 1 from public.players where id = x.value::uuid and not archived)) then
    raise exception 'Ersatzspieler nicht gefunden' using errcode = 'P0001';
  end if;
  update public.tournaments
     set config = config || jsonb_build_object('withdrawn', coalesce(p_withdrawn, '[]'), 'subs', coalesce(p_subs, '{}'))
   where id = p_tour;
end $$;
revoke execute on function public.tour_roster(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.tour_roster(uuid, jsonb, jsonb) to authenticated, service_role;
