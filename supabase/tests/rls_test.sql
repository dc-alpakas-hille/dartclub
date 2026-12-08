\set ON_ERROR_STOP 1
\set QUIET 1
-- Admin anlegen und als Auth-Benutzer verknüpfen
update players set auth_user = '00000000-0000-0000-0000-00000000000a' where name = 'Gerrit';
set test.uid = '00000000-0000-0000-0000-00000000000a';
set role authenticated;
select 'admin is_admin', is_admin();
select create_player('11111111-1111-1111-1111-111111111111', 'Jonas Brandt', 'liga', array['odl','mkla']) is not null as created_liga;
select create_player('22222222-2222-2222-2222-222222222222', 'Frank Oevermann', 'mitglied') is not null as created_member;
reset role;
update players set auth_user = '00000000-0000-0000-0000-00000000000b' where name = 'Jonas Brandt';
insert into team_members values ('odl', (select id from players where name='Gerrit'));
insert into matches (id, team_id, starts_at, home, opponent) values ('m1', 'odl', now() + interval '3 days', true, 'DSC Warmsen');

-- Spieler Jonas: Zusage, kein Admin
set test.uid = '00000000-0000-0000-0000-00000000000b';
set role authenticated;
select 'jonas admin?', is_admin(), 'member?', is_member();
select 'rsvp self', set_rsvp('m1', '11111111-1111-1111-1111-111111111111', 'y');
do $$ begin perform set_rsvp('m1', (select id from players where name='Gerrit'), 'n'); raise exception 'FEHLER: fremde Zusage erlaubt'; exception when insufficient_privilege then raise notice 'ok: fremde Zusage abgelehnt'; end $$;
select 'rsvp mit PIN', set_rsvp('m1', (select id from players where name='Gerrit'), 'm', '1234');
select 'rsvp falsche PIN', set_rsvp('m1', (select id from players where name='Gerrit'), 'm', '9999');
do $$ begin perform create_player(gen_random_uuid(), 'X', 'mitglied'); raise exception 'FEHLER: Nicht-Admin legt Mitglied an'; exception when insufficient_privilege then raise notice 'ok: nur Admin legt Mitglieder an'; end $$;
select 'gast', create_player('33333333-3333-3333-3333-333333333333', 'Tom', 'gast') is not null;
do $$ begin perform pin_hash from players limit 1; raise exception 'FEHLER: pin_hash lesbar'; exception when insufficient_privilege then raise notice 'ok: pin_hash nicht lesbar'; end $$;
select 'spieler sichtbar', count(*) from players;
-- Spiel speichern (idempotent)
select save_game('{"id":"44444444-4444-4444-4444-444444444444","type":"x01","cfg":{"start":301,"legs":1,"dout":true},
 "started_at":"2026-12-08T10:00:00Z","ended_at":"2026-12-08T10:05:00Z","winner":"11111111-1111-1111-1111-111111111111","input_mode":"darts",
 "players":[{"player_id":"11111111-1111-1111-1111-111111111111","seat":0,"won":true,"summary":{"pts":301,"darts":12}},{"player_id":"33333333-3333-3333-3333-333333333333","seat":1,"summary":{"pts":200,"darts":9}}],
 "visits":[{"seq":0,"player_id":"11111111-1111-1111-1111-111111111111","score":180,"darts":["T20","T20","T20"],"rest_before":301},
           {"seq":1,"player_id":"33333333-3333-3333-3333-333333333333","score":60,"rest_before":301},
           {"seq":2,"player_id":"11111111-1111-1111-1111-111111111111","score":121,"darts":["T20","S25","D18"],"darts_thrown":3,"double_darts":1,"finish":true,"rest_before":121}]}'::jsonb);
select save_game('{"id":"44444444-4444-4444-4444-444444444444","type":"x01","cfg":{},"started_at":"2026-12-08T10:00:00Z","players":[],"visits":[]}'::jsonb);
select 'visits', count(*), 'darts of last', (select darts from visits where seq=2) from visits;
reset role;
-- Nicht-Mitglied sieht nichts
set test.uid = '00000000-0000-0000-0000-0000000000ff';
set role authenticated;
select 'fremder sieht spieler', count(*) from players;
reset role;
-- PIN-Sperre nach 5 Fehlversuchen
select check_pin((select id from players where name='Gerrit'), '0000') from generate_series(1,4);
do $$ begin perform check_pin((select id from players where name='Gerrit'), '1234'); raise exception 'FEHLER: keine Sperre'; exception when sqlstate 'P0001' then raise notice 'ok: PIN gesperrt (%)', sqlerrm; end $$;
-- Gäste aufräumen
update players set guest_day = current_date - 1 where kind = 'gast';
select 'aufgeraeumt', cleanup_guests(), (select count(*) from visits), (select count(*) from game_players), (select archived from players where name='Tom');
select 'login_names', count(*) from login_names('ALPAKA');
