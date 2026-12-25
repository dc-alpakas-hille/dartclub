-- Eigene Spieler: Jedes Mitglied kann Spieler von außerhalb des Vereins anlegen. Sie und ihre Statistik sieht nur, wer sie angelegt hat
-- (auch Admins nicht). Spiele mit eigenen Spielern sind „privat“ (games.private_by) und zählen in der normalen Statistik eines
-- Vereinsspielers nur, wenn er das einschaltet (players.count_private).
-- Eigene Spieler sind kind = 'gast' mit owner: Anmeldung, PIN, Kader und Vereinslisten lassen Gäste ohnehin aus.
alter table public.players
  add column if not exists owner uuid references public.players on delete cascade,
  add column if not exists count_private boolean not null default false;
create index if not exists players_owner on public.players (owner) where owner is not null;
grant select (owner, count_private) on public.players to authenticated;

alter table public.games add column if not exists private_by uuid references public.players on delete cascade;
alter table public.games add column if not exists private boolean generated always as (private_by is not null) stored;
create index if not exists games_private on public.games (private_by) where private_by is not null;
grant select (private) on public.games to authenticated;   -- private_by bleibt für Clients gesperrt

-- Namen eigener Spieler sind frei: Sie dürfen weder Vereinsnamen blockieren noch durch eine Fehlermeldung auffallen
drop index if exists public.players_active_name;
create unique index players_active_name on public.players (lower(name)) where not archived and owner is null;

-- ---------------------------------------------------------------- Anlegen, umbenennen, löschen
create or replace function public.own_player_save(p_id uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := public.current_player();
begin
  if me is null then raise exception 'nur mit eigener Anmeldung' using errcode = '42501'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Name fehlt' using errcode = 'P0001'; end if;
  insert into public.players (id, name, kind, pin_must_change, guest_day, owner)
  values (p_id, left(trim(p_name), 60), 'gast', false, (now() at time zone 'Europe/Berlin')::date, me)
  on conflict (id) do update set name = excluded.name where players.owner = me;
  if not found then raise exception 'keine Berechtigung' using errcode = '42501'; end if;
end $$;

-- Endgültig: Der Spieler und seine Aufnahmen verschwinden. Die eigenen Werte aus gemeinsamen Spielen bleiben (weiterhin privat).
create or replace function public.own_player_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.players where id = p_id and owner = public.current_player()) then
    raise exception 'keine Berechtigung' using errcode = '42501';
  end if;
  update public.games set winner = null where winner = p_id;
  delete from public.players where id = p_id;
  delete from public.games g where g.private_by = public.current_player()
    and not exists (select 1 from public.game_players gp where gp.game_id = g.id);
end $$;

create or replace function public.set_count_private(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.players set count_private = coalesce(p_on, false) where id = public.current_player();
  if not found then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
end $$;

-- ---------------------------------------------------------------- Sichtbarkeit
-- Eigene Spieler anderer Mitglieder
create or replace function public.foreign_own_players() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.players
   where owner is not null and owner is distinct from public.current_player()
$$;
-- Private Spiele, die der Angemeldete weder angelegt noch mitgespielt hat
create or replace function public.foreign_private_games() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(g.id), '{}') from public.games g
   where g.private_by is not null and g.private_by is distinct from public.current_player()
     and not exists (select 1 from public.game_players gp where gp.game_id = g.id and gp.player_id = public.current_player())
$$;
-- Vereinsspieler, deren Werte aus privaten Spielen in die normale Statistik einfließen
create or replace function public.counting_private() returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(id), '{}') from public.players where count_private and not hide_training
$$;
create or replace function public.game_shared(p_game uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.games where id = p_game and (source = 'tournament' or private_by = public.current_player()))
      or exists (select 1 from public.game_players where game_id = p_game and player_id = public.current_player())
$$;
create or replace function public.private_game_visible(p_game uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.game_shared(p_game)
      or exists (select 1 from public.game_players where game_id = p_game and player_id = any (public.counting_private()))
$$;
revoke execute on function public.own_player_save(uuid, text), public.own_player_delete(uuid), public.set_count_private(boolean),
  public.foreign_own_players(), public.foreign_private_games(), public.counting_private(), public.private_game_visible(uuid) from public, anon;
grant execute on function public.own_player_save(uuid, text), public.own_player_delete(uuid), public.set_count_private(boolean),
  public.foreign_own_players(), public.foreign_private_games(), public.counting_private(), public.private_game_visible(uuid) to authenticated, service_role;

alter policy read_players on public.players using (public.is_member() and (owner is null or owner = (select public.current_player())));
alter policy admin_players on public.players using (public.is_admin() and owner is null) with check (public.is_admin() and owner is null);

alter policy read_games on public.games using (
  public.is_member() and case when private_by is not null then public.private_game_visible(id)
    else source = 'tournament' or cardinality((select public.hidden_training())) = 0 or public.game_visible(id) end);
alter policy read_game_players on public.game_players using (
  public.is_member()
  and not (player_id = any ((select public.foreign_own_players())::uuid[]))
  and (not (game_id = any ((select public.foreign_private_games())::uuid[])) or player_id = any ((select public.counting_private())::uuid[]))
  and (not (player_id = any ((select public.hidden_training())::uuid[])) or public.game_shared(game_id)));
alter policy read_visits on public.visits using (
  public.is_member()
  and not (player_id = any ((select public.foreign_own_players())::uuid[]))
  and (not (game_id = any ((select public.foreign_private_games())::uuid[])) or player_id = any ((select public.counting_private())::uuid[]))
  and (not (player_id = any ((select public.hidden_training())::uuid[])) or public.game_shared(game_id)));

-- ---------------------------------------------------------------- Bestehende Funktionen
-- Spiel speichern (sonst wie 20261209000009): Spiele mit eigenen Spielern werden privat
create or replace function public.save_game(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  gid uuid := (p->>'id')::uuid;
  own uuid;   -- Besitzer der eigenen Spieler in diesem Spiel
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  select pl.owner into own from public.players pl
   where pl.owner is not null and pl.id in (select (x->>'player_id')::uuid from jsonb_array_elements(p->'players') x)
   order by (pl.owner is distinct from public.current_player()) desc limit 1;
  if own is not null and own is distinct from public.current_player() then
    raise exception 'Eigene Spieler kann nur einsetzen, wer sie angelegt hat' using errcode = '42501';
  end if;
  insert into public.games (id, type, cfg, source, tournament_id, match_key, winner, started_at, ended_at,
                            complete, input_mode, device, created_by, in_stats, private_by)
  values (gid, p->>'type', p->'cfg', coalesce(p->>'source', 'training'),
          (p->>'tournament_id')::uuid, p->>'match_key', (p->>'winner')::uuid,
          (p->>'started_at')::timestamptz, (p->>'ended_at')::timestamptz,
          coalesce((p->>'complete')::boolean, true), p->>'input_mode', p->>'device', public.current_player(),
          coalesce((p->>'in_stats')::boolean, true), own)
  on conflict (id) do nothing;
  if not found then return; end if;

  insert into public.game_players (game_id, player_id, seat, won, summary)
  select gid, (x->>'player_id')::uuid, (x->>'seat')::int, coalesce((x->>'won')::boolean, false), x->'summary'
    from jsonb_array_elements(p->'players') x;

  insert into public.visits (game_id, seq, player_id, leg, score, darts, darts_thrown, double_darts,
                             bust, finish, rest_before, target)
  select gid, (v->>'seq')::int, (v->>'player_id')::uuid, coalesce((v->>'leg')::int, 0), (v->>'score')::int,
         case when jsonb_typeof(v->'darts') = 'array' then array(select jsonb_array_elements_text(v->'darts')) end,
         coalesce((v->>'darts_thrown')::int, 3), coalesce((v->>'double_darts')::int, 0),
         coalesce((v->>'bust')::boolean, false), coalesce((v->>'finish')::boolean, false),
         (v->>'rest_before')::int, (v->>'target')::int
    from jsonb_array_elements(p->'visits') v;

  if p ? 'result' and (p->>'tournament_id') is not null then
    insert into public.tournament_results (tournament_id, match_key, pa, pb, la, lb, game_id)
    values ((p->>'tournament_id')::uuid, p->>'match_key', (p#>>'{result,pa}')::uuid, (p#>>'{result,pb}')::uuid,
            (p#>>'{result,la}')::int, (p#>>'{result,lb}')::int, gid)
    on conflict (tournament_id, match_key) do update
      set pa = excluded.pa, pb = excluded.pb, la = excluded.la, lb = excluded.lb,
          game_id = excluded.game_id, updated_at = now()
      where public.tournament_results.la is null;
  end if;
end $$;

-- Löschen: Admins wie bisher, private Spiele nur, wer sie angelegt hat
create or replace function public.delete_game(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare own uuid;
begin
  select private_by into own from public.games where id = p_id;
  if own is not null and own is distinct from public.current_player() then
    raise exception 'Das Spiel kann nur löschen, wer es angelegt hat' using errcode = '42501';
  end if;
  if own is null and not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  delete from public.tournament_results where game_id = p_id;
  delete from public.games where id = p_id;
end $$;

-- Nächtliches Aufräumen betrifft nur Tagesgäste, eigene Spieler bleiben
create or replace function public.cleanup_guests() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with g as (
    update public.players set archived = true
     where kind = 'gast' and owner is null and not archived and guest_day < (now() at time zone 'Europe/Berlin')::date
    returning id)
  select count(*) into n from g;
  delete from public.visits v using public.players p where v.player_id = p.id and p.kind = 'gast' and p.owner is null and p.archived;
  delete from public.game_players gp using public.players p where gp.player_id = p.id and p.kind = 'gast' and p.owner is null and p.archived;
  delete from public.games ga where not exists (select 1 from public.game_players gp where gp.game_id = ga.id);
  return n;
end $$;

create or replace function public.convert_guest(p_player uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  update public.players set kind = 'mitglied', guest_day = null,
         pin_hash = crypt('1234', gen_salt('bf')), pin_must_change = true
   where id = p_player and kind = 'gast' and owner is null;
end $$;

-- 3K-Abgleich: Ein eigener Spieler mit gleichem Namen ist nicht der Ligaspieler
create or replace function public.sync_create_player(p_name text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare pid uuid;
begin
  select id into pid from public.players
   where not archived and owner is null and (lower(name) = lower(trim(p_name)) or lower(trim(p_name)) = any(select lower(a) from unnest(aliases) a))
   order by created_at limit 1;
  if pid is not null then return pid; end if;
  insert into public.players (name, kind, pin_hash, pin_must_change)
  values (trim(p_name), 'liga', crypt('1234', gen_salt('bf')), true) returning id into pid;
  return pid;
end $$;

-- Zusammenführen (sonst wie 20261225000034)
create or replace function public.merge_players(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = public as $$
declare f public.players; i public.players;
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  select * into f from public.players where id = p_from for update;
  select * into i from public.players where id = p_into for update;
  if f.id is null or i.id is null or f.id = i.id then raise exception 'Bitte zwei verschiedene Spieler wählen' using errcode = 'P0001'; end if;
  if f.owner is not null or i.owner is not null then raise exception 'Eigene Spieler lassen sich nicht zusammenführen' using errcode = 'P0001'; end if;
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
  -- eigene Spieler und private Spiele ziehen mit um
  update public.players set owner = p_into where owner = p_from;
  update public.games set private_by = p_into where private_by = p_from;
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
  update public.players set hide_training = i.hide_training or f.hide_training, hide_autodarts = i.hide_autodarts or f.hide_autodarts,
    count_private = i.count_private and (f.count_private or f.auth_user is null) where id = p_into;
end $$;

