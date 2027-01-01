-- Frühere 3K-Saisons nachträglich übernehmen: Mit den 3K-Kennungen holt der Abgleich (sync-3k) die Spiele einmalig nach.
-- imported = true, sobald alle Spieltage da sind. Ohne threek_participant ist nichts zu holen (Saison wurde laufend abgeglichen).
alter table public.league_seasons add column if not exists threek_backend text;
alter table public.league_seasons add column if not exists threek_participant int;
alter table public.league_seasons add column if not exists threek_org int;
alter table public.league_seasons add column if not exists imported boolean not null default false;

-- Saison 2025. archived_at liegt vor dem ersten Spieltag der laufenden Saison, weil der Regel-Check danach deren Beginn bestimmt.
insert into public.league_seasons (event_id, team_id, label, archived_at, threek_backend, threek_participant, threek_org)
select v.event_id, v.team_id, v.label, v.archived_at::timestamptz, v.backend, v.participant, v.org
from (values
  (248,   'mkla', 'MKL A Liga 2025',              '2026-01-17T12:00:00Z', 'backend5.3k-darts.com/2k-backend5', 2698,   6),
  (249,   'mklc', 'MKL B Liga 2025 (Hille 2)',    '2026-01-17T12:00:00Z', 'backend5.3k-darts.com/2k-backend5', 2714,   6),
  (21238, 'odl',  'ODL 2025/26 Meisterrunde',     '2026-02-28T12:00:00Z', 'backend4.3k-darts.com/2k-backend4', 441867, 5),
  (16073, 'odl',  'ODL 2025/26 Vorrunde',         '2026-01-10T12:00:00Z', 'backend4.3k-darts.com/2k-backend4', 310446, 5),
  (9206,  'odl',  'ODL 2025 2. Division',         '2025-08-31T12:00:00Z', 'backend4.3k-darts.com/2k-backend4', 184084, 5)
) as v(event_id, team_id, label, archived_at, backend, participant, org)
where exists (select 1 from public.teams t where t.id = v.team_id)
on conflict (event_id) do nothing;
