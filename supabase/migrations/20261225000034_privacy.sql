-- Trainings- und Autodarts-Spiele vor anderen ausblenden (jeder Spieler für sich, Konto → Sichtbarkeit).
-- Liga- und Turnierspiele bleiben immer für alle Mitglieder sichtbar.
-- Ausgeblendetes liefert die Datenbank nur noch an den Spieler selbst; gemeinsame Trainingsspiele sehen alle, die mitgespielt haben.
alter table public.players
  add column if not exists hide_training  boolean not null default false,
  add column if not exists hide_autodarts boolean not null default false;
grant select (hide_training, hide_autodarts) on public.players to authenticated;

create or replace function public.set_privacy(p_training boolean, p_autodarts boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.players set hide_training = coalesce(p_training, false), hide_autodarts = coalesce(p_autodarts, false)
   where id = public.current_player();
  if not found then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
end $$;
revoke execute on function public.set_privacy(boolean, boolean) from public, anon;
grant execute on function public.set_privacy(boolean, boolean) to authenticated, service_role;

-- Spieler, deren Trainingsspiele der Angemeldete nicht sehen darf (er selbst ist nie dabei)
create or replace function public.hidden_training() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.players
   where hide_training and id is distinct from public.current_player()
$$;
create or replace function public.hidden_autodarts() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.players
   where hide_autodarts and id is distinct from public.current_player()
$$;
-- Turnierspiel oder selbst mitgespielt: immer ganz sichtbar
create or replace function public.game_shared(p_game uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.games where id = p_game and source = 'tournament')
      or exists (select 1 from public.game_players where game_id = p_game and player_id = public.current_player())
$$;
-- Spiel ansehen: nur verborgen, wenn alle Beteiligten ihre Trainingsspiele ausblenden
create or replace function public.game_visible(p_game uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.game_shared(p_game)
      or not exists (select 1 from public.game_players where game_id = p_game)
      or exists (select 1 from public.game_players where game_id = p_game and not (player_id = any (public.hidden_training())))
$$;
revoke execute on function public.hidden_training(), public.hidden_autodarts(), public.game_shared(uuid), public.game_visible(uuid) from public, anon;
grant execute on function public.hidden_training(), public.hidden_autodarts(), public.game_shared(uuid), public.game_visible(uuid) to authenticated, service_role;

alter policy read_games on public.games using (
  public.is_member() and (source = 'tournament' or cardinality((select public.hidden_training())) = 0 or public.game_visible(id)));
alter policy read_game_players on public.game_players using (
  public.is_member() and (not (player_id = any ((select public.hidden_training())::uuid[])) or public.game_shared(game_id)));
alter policy read_visits on public.visits using (
  public.is_member() and (not (player_id = any ((select public.hidden_training())::uuid[])) or public.game_shared(game_id)));
alter policy read_autodarts_games on public.autodarts_games using (
  public.is_member() and not (player_id = any ((select public.hidden_autodarts())::uuid[])));

-- Sieger und Ersteller stehen auch im Spiel selbst und würden einen ausgeblendeten Mitspieler verraten; die App liest sie nicht
revoke select on public.games from authenticated;
do $$ begin
  execute (select format('grant select (%s) on public.games to authenticated', string_agg(quote_ident(column_name), ', '))
             from information_schema.columns
            where table_schema = 'public' and table_name = 'games' and column_name not in ('winner', 'created_by'));
end $$;

-- Zusammenführen (sonst wie 20261225000033)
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
  -- Ausgeblendet bleibt ausgeblendet: Hat einer der beiden Einträge etwas verborgen, gilt das auch danach
  update public.players set hide_training = i.hide_training or f.hide_training, hide_autodarts = i.hide_autodarts or f.hide_autodarts where id = p_into;
end $$;
