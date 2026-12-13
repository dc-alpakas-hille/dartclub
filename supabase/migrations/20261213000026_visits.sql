-- Einzelne Aufnahmen je Leg für die Leg-Detailansicht („Bestes Leg“ antippen).
-- Eigene Spalte, damit die App sie nur beim Öffnen eines Spiels lädt und nicht mit der ganzen Statistik.
-- Format: { "s": [[Aufnahme, …] je Leg], "o": [...] Gegner }, Aufnahme = { p: Punkte, n: Darts, b: 1 bei überworfen, t: ["T20","S5","D16"] }
-- null = noch nicht abgefragt (ältere Spiele holt der nächste Abgleich nach), {} = Quelle liefert keine Aufnahmen.
alter table public.autodarts_games add column if not exists visits jsonb;
alter table public.liga_games add column if not exists visits jsonb;
