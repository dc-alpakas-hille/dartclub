-- Autodarts: abgebrochene Spiele (niemand hat ein Leg gewonnen, z. B. 0:0) entfernen; neue werden nicht mehr übernommen.
delete from public.autodarts_games
 where coalesce((summary->>'legsW')::int, 0) = 0 and coalesce((opp->>'legsW')::int, 0) = 0;
