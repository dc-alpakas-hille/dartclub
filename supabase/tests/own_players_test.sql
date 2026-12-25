-- Eigene Spieler und private Spiele (nach local_stub.sql, Migrationen und seed.sql ausführen)
\set ON_ERROR_STOP 1
\set QUIET 1
insert into players (id, name, kind, auth_user, is_admin) values
  ('a1000000-0000-4000-8000-000000000001', 'Anna Own', 'mitglied', '00000000-0000-0000-0000-0000000000b1', false),
  ('a1000000-0000-4000-8000-000000000002', 'Ben Own',  'mitglied', '00000000-0000-0000-0000-0000000000b2', false),
  ('a1000000-0000-4000-8000-000000000003', 'Cem Own',  'mitglied', '00000000-0000-0000-0000-0000000000b3', true);
create function pg_temp.g(gid text, pids text[]) returns jsonb language sql as $$
  select jsonb_build_object('id', gid, 'type', 'x01', 'cfg', '{}'::jsonb, 'source', 'training', 'winner', pids[1], 'started_at', now(),
    'players', (select jsonb_agg(jsonb_build_object('player_id', p, 'seat', n - 1, 'won', n = 1, 'summary', '{}'::jsonb)) from unnest(pids) with ordinality x(p, n)),
    'visits', (select jsonb_agg(jsonb_build_object('seq', n, 'player_id', p, 'score', 60)) from unnest(pids) with ordinality x(p, n))) $$;
-- sichtbar: eigene Spieler/Spiele/Spielerwerte/Aufnahmen
create function pg_temp.want(who text, uid text, exp text) returns text language plpgsql as $$
declare got text;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000' || uid, false);
  got := concat_ws('/', (select count(*) from public.players where owner is not null), (select count(*) from public.games where id::text like 'b1000000%'),
    (select count(*) from public.game_players where game_id::text like 'b1000000%'), (select count(*) from public.visits where game_id::text like 'b1000000%'));
  if got <> exp then raise exception 'FEHLER: % sieht % statt %', who, got, exp; end if;
  return 'ok: ' || who || ' ' || got;
end $$;
create function pg_temp.denied(what text, q text) returns text language plpgsql as $$
begin
  begin execute q; exception when insufficient_privilege then return 'ok: verweigert, ' || what; end;
  raise exception 'FEHLER: erlaubt, %', what;
end $$;

set role authenticated;
set test.uid = '00000000-0000-0000-0000-0000000000b1';
select own_player_save('d1000000-0000-4000-8000-000000000001', 'Tom');
select own_player_save('d1000000-0000-4000-8000-000000000002', 'Ben Own');   -- gleicher Name wie ein Vereinsspieler ist erlaubt
select save_game(pg_temp.g('b1000000-0000-4000-8000-000000000001', '{d1000000-0000-4000-8000-000000000001,a1000000-0000-4000-8000-000000000001}'));   -- Tom, Anna
select save_game(pg_temp.g('b1000000-0000-4000-8000-000000000002', '{a1000000-0000-4000-8000-000000000001,a1000000-0000-4000-8000-000000000002,d1000000-0000-4000-8000-000000000001}'));   -- Anna, Ben, Tom
select save_game(pg_temp.g('b1000000-0000-4000-8000-000000000003', '{d1000000-0000-4000-8000-000000000001}'));   -- nur Tom
select save_game(pg_temp.g('b1000000-0000-4000-8000-000000000004', '{a1000000-0000-4000-8000-000000000001}'));   -- normales Spiel
select pg_temp.want('Anna (Besitzerin)', 'b1', '2/4/7/7');
select pg_temp.want('Ben (Mitspieler, ohne Tom)', 'b2', '0/2/3/3');
select pg_temp.want('Cem (Admin, unbeteiligt)', 'b3', '0/1/1/1');
select pg_temp.want('Fremder', 'ff', '0/0/0/0');

-- Anna lässt ihre Werte einfließen: Cem sieht nur Annas Seite
set test.uid = '00000000-0000-0000-0000-0000000000b1';
select set_count_private(true);
select pg_temp.want('Cem, Anna zählt mit', 'b3', '0/3/3/3');
set test.uid = '00000000-0000-0000-0000-0000000000b1';
select set_privacy(true, false);
select pg_temp.want('Cem, Anna blendet Training aus', 'b3', '0/0/0/0');
set test.uid = '00000000-0000-0000-0000-0000000000b2';
select set_privacy(true, false);
select pg_temp.want('Anna sieht Bens Seite im eigenen Spiel', 'b1', '2/4/7/7');
select set_privacy(false, false);
set test.uid = '00000000-0000-0000-0000-0000000000b2';
select set_privacy(false, false);

-- Rechte
select pg_temp.denied('Ben benennt Tom um', $$select own_player_save('d1000000-0000-4000-8000-000000000001', 'X')$$);
select pg_temp.denied('Ben löscht Tom', $$select own_player_delete('d1000000-0000-4000-8000-000000000001')$$);
select pg_temp.denied('Ben spielt mit Tom', $$select save_game(pg_temp.g('b1000000-0000-4000-8000-000000000009', '{d1000000-0000-4000-8000-000000000001}'))$$);
select pg_temp.denied('Ben liest private_by', $$select private_by from public.games$$);
set test.uid = '00000000-0000-0000-0000-0000000000b3';
select pg_temp.denied('Admin löscht privates Spiel', $$select delete_game('b1000000-0000-4000-8000-000000000001')$$);
select convert_guest('d1000000-0000-4000-8000-000000000001');
update players set name = 'X' where id = 'd1000000-0000-4000-8000-000000000001';
set test.uid = '00000000-0000-0000-0000-0000000000ff';
select pg_temp.denied('Fremder legt Spieler an', $$select own_player_save(gen_random_uuid(), 'X')$$);
reset role;
do $$ begin
  if not exists (select 1 from players where id = 'd1000000-0000-4000-8000-000000000001' and name = 'Tom' and kind = 'gast') then raise exception 'FEHLER: Admin konnte Tom ändern'; end if;
  -- 3K-Abgleich ordnet den Ligaspieler nicht dem eigenen Spieler zu
  if sync_create_player('Tom') = 'd1000000-0000-4000-8000-000000000001' then raise exception 'FEHLER: 3K trifft eigenen Spieler'; end if;
  if sync_create_player('Ben Own') <> 'a1000000-0000-4000-8000-000000000002' then raise exception 'FEHLER: 3K findet Ben nicht'; end if;
  -- nächtliches Aufräumen
  update players set guest_day = current_date - 3 where owner is not null;
  perform cleanup_guests();
  if (select count(*) from players where owner is not null and not archived) <> 2 or (select count(*) from visits where game_id::text like 'b1000000%') <> 7 then raise exception 'FEHLER: Aufräumen trifft eigene Spieler'; end if;
  raise notice 'ok: Admin, 3K, Aufräumen';
end $$;

-- Zusammenführen: eigene Spieler und private Spiele ziehen mit
insert into players (id, name, kind) values ('a1000000-0000-4000-8000-000000000004', 'Anna Own P', 'liga');
set role authenticated;
set test.uid = '00000000-0000-0000-0000-0000000000b3';
select merge_players('a1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000004');
select pg_temp.want('Anna nach dem Zusammenführen', 'b1', '2/4/7/7');
-- Löschen: Toms Werte weg, Annas und Bens bleiben und bleiben privat
select own_player_delete('d1000000-0000-4000-8000-000000000001');
select pg_temp.want('Anna nach dem Löschen', 'b1', '1/3/4/4');
select pg_temp.want('Cem nach dem Löschen (Anna zählt nach dem Zusammenführen nicht mehr mit)', 'b3', '0/1/1/1');
set test.uid = '00000000-0000-0000-0000-0000000000b1';
select delete_game('b1000000-0000-4000-8000-000000000002');
select pg_temp.want('Anna nach Spiel löschen', 'b1', '1/2/2/2');
reset role;
