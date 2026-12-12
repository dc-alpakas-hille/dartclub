-- Autodarts: nur noch 501 gegen echte Gegner (ohne Bots und Solo). Bisher übernommene Spiele
-- lassen sich nicht sicher nach Bots unterscheiden, deshalb einmal leeren; der nächste Abgleich
-- holt die passenden Spiele neu.
delete from public.autodarts_games;
update public.autodarts_links set last_result = null;
