-- Erkennungsquote: nur das eigene Konto (nach local_stub.sql, Migrationen und seed.sql ausführen)
\set ON_ERROR_STOP on
insert into players (id, name, kind, auth_user) values
  ('a3000000-0000-4000-8000-000000000001', 'Anna Recog', 'liga', '00000000-0000-0000-0000-0000000000d1'),
  ('a3000000-0000-4000-8000-000000000002', 'Ben Recog', 'liga', '00000000-0000-0000-0000-0000000000d2');
create function pg_temp.want(what text, uid text, n int) returns void language plpgsql as $$
declare c int; begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000' || uid, false);
  select coalesce(sum(b.n), 0) into c from board_recog b;
  if c <> want.n then raise exception 'FEHLER %: % statt %', what, c, want.n; end if;
  raise notice 'ok: %', what;
end $$;
create function pg_temp.denied(what text, q text) returns void language plpgsql as $$
begin
  begin execute q; exception when insufficient_privilege or check_violation then raise notice 'ok: %', what; return; end;
  raise exception 'FEHLER %: erlaubt', what;
end $$;
set role authenticated;
set test.uid = '00000000-0000-0000-0000-0000000000d1';
insert into board_recog (rig, day, n, bad) values ('c3000000-0000-4000-8000-000000000001', '2026-12-26', 3, 0);
insert into board_recog (rig, day, n, bad) values ('c3000000-0000-4000-8000-000000000001', '2026-12-26', 9, 1)
  on conflict (account, rig, day) do update set n = excluded.n, bad = excluded.bad;
select pg_temp.want('Anna sieht ihren letzten Stand', 'd1', 9);
select pg_temp.want('Ben sieht nichts', 'd2', 0);
select pg_temp.denied('Ben schreibt in Annas Konto', $$insert into board_recog values ('00000000-0000-0000-0000-0000000000d1', gen_random_uuid(), '2026-12-26', 1, 0)$$);
select pg_temp.denied('mehr Fehler als Darts', $$insert into board_recog (rig, day, n, bad) values (gen_random_uuid(), '2026-12-26', 1, 2)$$);
set test.uid = '00000000-0000-0000-0000-0000000000ff';
select pg_temp.denied('Fremder', $$insert into board_recog (rig, day, n, bad) values (gen_random_uuid(), '2026-12-26', 1, 0)$$);
reset role;
