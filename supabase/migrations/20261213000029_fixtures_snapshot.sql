-- Spieltage der Mannschaft (gespielt und offen) als eigener Snapshot für den Reiter „Ligen“
alter table public.league_snapshots drop constraint if exists league_snapshots_kind_check;
alter table public.league_snapshots add constraint league_snapshots_kind_check
  check (kind in ('statistics', 'performance', 'meta', 'fixtures'));
