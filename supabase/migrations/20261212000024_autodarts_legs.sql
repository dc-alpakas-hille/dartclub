-- Autodarts: auch die Gegnerseite und die Werte je Leg speichern (für „Bestes Einzel / Doppel“).
-- Bisher übernommene Spiele haben das noch nicht, deshalb einmal leeren; der nächste Abgleich holt sie neu.
alter table public.autodarts_games add column if not exists opp jsonb;
delete from public.autodarts_games;
update public.autodarts_links set last_result = null;
