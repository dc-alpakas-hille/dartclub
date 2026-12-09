-- Teilnehmer in ein laufendes Turnier nachtragen (jedes Mitglied, z. B. am Vereinstablet).
-- Wird hinten an die Setzliste angehängt; Gruppenspiele heißen ab dann nach dem Spielerpaar (config.pk),
-- damit eingetragene Ergebnisse gültig bleiben. Ob der Turnierbaum es zulässt, prüft die App vorher.
create or replace function public.tour_add_entrant(p_tour uuid, p_player uuid, p_partner uuid default null)
returns uuid[] language plpgsql security definer set search_path = public as $$
declare t public.tournaments; e uuid[];
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  select * into t from public.tournaments where id = p_tour and not deleted for update;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  if t.status <> 'running' then raise exception 'Das Turnier ist noch nicht gestartet, bitte normal anmelden' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.players where id = p_player and not archived)
     or (p_partner is not null and not exists (select 1 from public.players where id = p_partner and not archived)) then
    raise exception 'Spieler nicht gefunden' using errcode = 'P0001';
  end if;
  if (t.config ? 'pairs') <> (p_partner is not null) then
    raise exception 'Im Doppel braucht es einen Partner, im Einzel keinen' using errcode = 'P0001';
  end if;
  if p_player = any(t.entrants) or p_partner = any(t.entrants)
     or exists (select 1 from jsonb_each_text(coalesce(t.config->'pairs', '{}')) x where x.value::uuid in (p_player, p_partner)) then
    raise exception 'Ist schon im Turnier' using errcode = 'P0001';
  end if;
  update public.tournaments
     set entrants = array_append(entrants, p_player),
         config = config || jsonb_build_object('pk', true)
                || case when p_partner is null then '{}'::jsonb
                        else jsonb_build_object('pairs', coalesce(config->'pairs', '{}') || jsonb_build_object(p_player::text, p_partner)) end
   where id = p_tour returning entrants into e;
  return e;
end $$;

revoke execute on function public.tour_add_entrant(uuid, uuid, uuid) from public, anon;
grant execute on function public.tour_add_entrant(uuid, uuid, uuid) to authenticated;
