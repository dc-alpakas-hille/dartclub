-- Ligaspiele, bei denen der erste Nachlade-Lauf keine Aufnahmen gefunden hat, noch einmal abfragen
-- (der Abgleich vermerkt jetzt, warum nichts gefunden wurde).
update public.liga_games set visits = null where visits = '{}'::jsonb;
