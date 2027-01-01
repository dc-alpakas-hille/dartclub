-- Heatmap: Einstiche werden mit dem Spiel gespeichert und gelten als Teil der Aufnahme (nach local_stub.sql, Migrationen und seed.sql ausführen)
\set ON_ERROR_STOP on
insert into players (id, name, kind, auth_user, hide_training) values
  ('a4000000-0000-4000-8000-000000000001', 'Anna Spot', 'liga', '00000000-0000-0000-0000-0000000000e1', true),
  ('a4000000-0000-4000-8000-000000000002', 'Ben Spot', 'liga', '00000000-0000-0000-0000-0000000000e2', false);
set role authenticated;
set test.uid = '00000000-0000-0000-0000-0000000000e1';
select save_game(jsonb_build_object('id', 'b4000000-0000-4000-8000-000000000001', 'type', 'x01', 'cfg', '{}'::jsonb, 'started_at', now(),
  'players', '[{"player_id":"a4000000-0000-4000-8000-000000000001","seat":0,"summary":{}}]'::jsonb,
  'visits', '[{"seq":0,"player_id":"a4000000-0000-4000-8000-000000000001","score":60,"spots":[[3,101],null,[-12,98]]},
              {"seq":1,"player_id":"a4000000-0000-4000-8000-000000000001","score":60,"spots":null},
              {"seq":2,"player_id":"a4000000-0000-4000-8000-000000000001","score":60}]'::jsonb));
do $$ begin
  if (select jsonb_agg(spots) from visits where game_id = 'b4000000-0000-4000-8000-000000000001' and spots is not null) <> '[[[3,101],null,[-12,98]]]' then raise exception 'FEHLER: Einstiche falsch gespeichert'; end if;
  if (select count(*) from visits where game_id = 'b4000000-0000-4000-8000-000000000001') <> 3 then raise exception 'FEHLER: Aufnahmen fehlen'; end if;
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000e2', false);
  if exists (select 1 from visits where spots is not null and game_id = 'b4000000-0000-4000-8000-000000000001') then raise exception 'FEHLER: ausgeblendetes Training sichtbar'; end if;
  raise notice 'ok: Einstiche';
end $$;
reset role;
