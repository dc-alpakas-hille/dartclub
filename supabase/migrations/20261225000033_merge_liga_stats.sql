-- Zusammenführen zweier Spieler: Liga-Spieltage dürfen danach nicht doppelt entstehen (sonst wie 20261212000022)
create or replace function public.merge_players(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = public as $$
declare f public.players; i public.players;
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  select * into f from public.players where id = p_from for update;
  select * into i from public.players where id = p_into for update;
  if f.id is null or i.id is null or f.id = i.id then raise exception 'Bitte zwei verschiedene Spieler wählen' using errcode = 'P0001'; end if;
  if f.auth_user is not null and i.auth_user is not null then
    raise exception 'Beide Einträge haben schon ein eigenes Login. Bitte den Eintrag behalten, mit dem sich der Spieler anmeldet, und den anderen dort hinein zusammenführen, nachdem er sich dort nicht mehr anmeldet.' using errcode = 'P0001';
  end if;

  -- Tabellen mit (…, player_id) als Schlüssel: übernehmen, Doppelte verwerfen
  insert into public.team_members (team_id, player_id, captain) select team_id, p_into, captain from public.team_members where player_id = p_from on conflict do nothing;
  delete from public.team_members where player_id = p_from;
  insert into public.rsvps (match_id, player_id, status, updated_at) select match_id, p_into, status, updated_at from public.rsvps where player_id = p_from on conflict do nothing;
  delete from public.rsvps where player_id = p_from;
  insert into public.lineups (match_id, player_id, set_by, updated_at) select match_id, p_into, set_by, updated_at from public.lineups where player_id = p_from on conflict do nothing;
  delete from public.lineups where player_id = p_from;
  update public.game_players gp set player_id = p_into where player_id = p_from
    and not exists (select 1 from public.game_players x where x.game_id = gp.game_id and x.player_id = p_into);
  update public.visits set player_id = p_into where player_id = p_from;
  -- Liga-Spieltage: Die Zeilen-ID enthält die Spieler-ID ('3k:<Spieltag>:<Spieler>'). Sie muss mit umziehen, sonst legt der
  -- 3K-Abgleich denselben Spieltag beim nächsten Abruf ein zweites Mal an.
  -- Haben beide den Spieltag: leere oder gleiche Einträge verwerfen, unterschiedliche (verschiedene Einzel) bleiben erhalten.
  delete from public.liga_stats a using public.liga_stats b
    where a.player_id = p_from and b.id = '3k:' || split_part(a.id, ':', 2) || ':' || p_into
      and (a.games = 0 or (a.games = b.games and a.summary - 'n60' - 'n80' = b.summary - 'n60' - 'n80'));
  delete from public.liga_stats b using public.liga_stats a
    where a.player_id = p_from and a.games > 0 and b.games = 0 and b.id = '3k:' || split_part(a.id, ':', 2) || ':' || p_into;
  update public.liga_stats a set player_id = p_into,
    id = case when a.id like '3k:%' and not exists (select 1 from public.liga_stats x where x.id = '3k:' || split_part(a.id, ':', 2) || ':' || p_into)
      then '3k:' || split_part(a.id, ':', 2) || ':' || p_into else a.id end
    where a.player_id = p_from;
  update public.liga_games set players = array_replace(players, p_from, p_into) where p_from = any(players);
  update public.autodarts_games set player_id = p_into where player_id = p_from;
  update public.autodarts_links set player_id = p_into where player_id = p_from
    and not exists (select 1 from public.autodarts_links x where x.player_id = p_into);
  update public.games set winner = p_into where winner = p_from;
  update public.games set created_by = p_into where created_by = p_from;
  update public.lineups set set_by = p_into where set_by = p_from;
  update public.tournament_results set pa = p_into where pa = p_from;
  update public.tournament_results set pb = p_into where pb = p_from;
  update public.tournaments set created_by = p_into where created_by = p_from;
  update public.tournaments set entrants = array_replace(entrants, p_from, p_into) where p_from = any(entrants);
  update public.tournaments set config = replace(config::text, p_from::text, p_into::text)::jsonb where config::text like '%' || p_from::text || '%';
  update public.live_games set state = replace(state::text, p_from::text, p_into::text)::jsonb where state::text like '%' || p_from::text || '%';

  update public.players set
    aliases = (select coalesce(array_agg(distinct a), '{}') from unnest(i.aliases || f.aliases || array[f.name]) a where lower(a) <> lower(i.name)),
    is_admin = i.is_admin or f.is_admin,
    kind = case when i.kind = 'liga' and f.kind = 'mitglied' then f.kind else i.kind end
  where id = p_into;
  if i.auth_user is null and f.auth_user is not null then
    -- Login des alten Eintrags übernehmen (PIN bleibt gleich)
    update public.players set auth_user = null where id = p_from;
    update public.players set auth_user = f.auth_user, pin_hash = f.pin_hash, pin_must_change = f.pin_must_change where id = p_into;
  end if;
  delete from public.players where id = p_from;
end $$;
revoke execute on function public.merge_players(uuid, uuid) from public, anon;
grant execute on function public.merge_players(uuid, uuid) to authenticated, service_role;
