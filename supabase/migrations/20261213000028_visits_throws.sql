-- 3K liefert die Aufnahmen nur mit ?throws=1. Alle Ligaspiele ohne Aufnahmen noch einmal abfragen.
update public.liga_games set visits = null where visits is not null and not (visits ? 's');
