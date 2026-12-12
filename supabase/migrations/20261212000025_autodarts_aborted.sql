-- Autodarts: nur fertig gespielte Matches (mit Sieger, Ziel erreicht). Abgebrochene Spiele (0:0, 1:0 …) lassen sich
-- an den gespeicherten Werten nicht sicher erkennen, deshalb einmal leeren; der nächste Abgleich holt die fertigen neu.
delete from public.autodarts_games;
update public.autodarts_links set last_result = null;
