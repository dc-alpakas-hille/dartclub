-- Startdaten. Vereinscode und Admin-Name vor dem Ausführen anpassen.
insert into public.app_settings (key, value) values ('club_code', to_jsonb('ALPAKA'::text))
on conflict (key) do nothing;   -- später ändern: siehe Anleitung

insert into public.teams (id, name, league, need, sort) values
  ('odl',  'DC Alpakas Hille',   'ODL Division 1', 4, 1),
  ('mkla', 'DC Alpakas Hille',   'MKL A Liga',     4, 2),
  ('mklc', 'DC Alpakas Hille 2', 'MKL C Liga',     4, 3)
on conflict (id) do nothing;

-- Erster Admin, PIN 1234 (muss beim ersten Anmelden geändert werden)
insert into public.players (name, kind, is_admin, pin_hash, pin_must_change)
select 'Gerrit', 'liga', true, extensions.crypt('1234', extensions.gen_salt('bf')), true
where not exists (select 1 from public.players where is_admin);
