-- Sichtbarkeit: ausgeblendete Trainings- und Autodarts-Spiele (nach local_stub.sql, Migrationen und seed.sql ausführen)
\set ON_ERROR_STOP 1
\set QUIET 1
insert into players (id, name, kind, auth_user) values
  ('a0000000-0000-4000-8000-000000000001', 'Anna Test', 'mitglied', '00000000-0000-0000-0000-0000000000a1'),
  ('a0000000-0000-4000-8000-000000000002', 'Ben Test',  'mitglied', '00000000-0000-0000-0000-0000000000a2'),
  ('a0000000-0000-4000-8000-000000000003', 'Cem Test',  'mitglied', '00000000-0000-0000-0000-0000000000a3');
insert into tournaments (id, name, played_on, config, entrants) values ('c0000000-0000-4000-8000-000000000001', 'T', current_date, '{}', '{}');
insert into games (id, type, cfg, source, tournament_id, winner, started_at) values
  ('b0000000-0000-4000-8000-000000000001', 'x01', '{}', 'training',   null, null, now()),   -- Anna allein
  ('b0000000-0000-4000-8000-000000000002', 'x01', '{}', 'training',   null, 'a0000000-0000-4000-8000-000000000001', now()),   -- Anna + Ben
  ('b0000000-0000-4000-8000-000000000003', 'x01', '{}', 'tournament', 'c0000000-0000-4000-8000-000000000001', null, now());   -- Turnier Anna + Ben
insert into game_players (game_id, player_id, seat, won, summary)
  select g::uuid, p::uuid, s, false, '{}' from (values
  ('b0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000001', 0),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000001', 0),
  ('b0000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-000000000002', 1),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000001', 0),
  ('b0000000-0000-4000-8000-000000000003', 'a0000000-0000-4000-8000-000000000002', 1)) x(g, p, s);
insert into visits (game_id, seq, player_id, score) select game_id, seat, player_id, 60 from game_players where game_id::text like 'b0000000%';
insert into autodarts_games (id, player_id, played_at, played_on, summary) values ('ad:privtest', 'a0000000-0000-4000-8000-000000000001', now(), current_date, '{}');

create function pg_temp.seen() returns text language sql as $$
  select concat_ws('/', (select count(*) from public.games where id::text like 'b0000000%'), (select count(*) from public.game_players where game_id::text like 'b0000000%'),
    (select count(*) from public.visits where game_id::text like 'b0000000%'), (select count(*) from public.autodarts_games where id = 'ad:privtest')) $$;
create function pg_temp.want(who text, uid text, exp text) returns text language plpgsql as $$
declare got text;
begin
  perform set_config('test.uid', uid, false);
  got := pg_temp.seen();
  if got <> exp then raise exception 'FEHLER: % sieht % statt %', who, got, exp; end if;
  return 'ok: ' || who || ' ' || got;
end $$;

set role authenticated;
-- Spiele/Spieler/Aufnahmen/Autodarts
select pg_temp.want('vorher Cem', '00000000-0000-0000-0000-0000000000a3', '3/5/5/1');
select pg_temp.want('Anna', '00000000-0000-0000-0000-0000000000a1', '3/5/5/1');
select set_privacy(true, true);
select pg_temp.want('Anna selbst', '00000000-0000-0000-0000-0000000000a1', '3/5/5/1');
select pg_temp.want('Ben (Mitspieler)', '00000000-0000-0000-0000-0000000000a2', '2/4/4/0');
select pg_temp.want('Cem (unbeteiligt)', '00000000-0000-0000-0000-0000000000a3', '2/3/3/0');
select pg_temp.want('Fremder', '00000000-0000-0000-0000-0000000000ff', '0/0/0/0');
do $$ begin perform winner from public.games limit 1; raise exception 'FEHLER: Sieger lesbar'; exception when insufficient_privilege then raise notice 'ok: Sieger nicht lesbar'; end $$;
do $$ begin perform set_privacy(false, false); raise exception 'FEHLER: Fremder ändert Sichtbarkeit'; exception when insufficient_privilege then raise notice 'ok: nur angemeldete Spieler'; end $$;
select pg_temp.want('Anna', '00000000-0000-0000-0000-0000000000a1', '3/5/5/1');
select set_privacy(false, true);
select pg_temp.want('Cem, nur Autodarts aus', '00000000-0000-0000-0000-0000000000a3', '3/5/5/0');
reset role;
-- Zusammenführen: ausgeblendet bleibt ausgeblendet
update players set is_admin = true where name = 'Ben Test';
update players set auth_user = null where name = 'Cem Test';
set test.uid = '00000000-0000-0000-0000-0000000000a2';
set role authenticated;
select merge_players('a0000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-000000000003');
reset role;
do $$ begin if not (select hide_autodarts from players where name = 'Cem Test') then raise exception 'FEHLER: Sichtbarkeit beim Zusammenführen verloren'; end if; raise notice 'ok: Zusammenführen'; end $$;
