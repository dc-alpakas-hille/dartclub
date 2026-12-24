-- X01: 60+ (60–79) und 80+ (80–99) für bereits gespeicherte Spiele aus den Aufnahmen nachtragen (wie 20261220000031 bei Highscore).
-- Spiele ohne Aufnahmen bleiben ohne n60/n80 und zählen in der App bei diesen Stufen nicht mit.

-- App-Spiele (Training und Turniere)
update public.game_players gp
set summary = gp.summary || jsonb_build_object(
  'n60', (select count(*) from public.visits v where v.game_id = gp.game_id and v.player_id = gp.player_id and v.score between 60 and 79),
  'n80', (select count(*) from public.visits v where v.game_id = gp.game_id and v.player_id = gp.player_id and v.score between 80 and 99))
from public.games g
where g.id = gp.game_id and g.type = 'x01' and not (gp.summary ? 'n60')
  and exists (select 1 from public.visits v where v.game_id = gp.game_id and v.player_id = gp.player_id);

-- Liga (3K) und Autodarts: Aufnahmen je Leg [[{p, n, b?}, …], …]; b = überworfen
create function pg_temp.bands(legs jsonb) returns jsonb language sql immutable as $$
  select case when count(*) = 0 then '{}'::jsonb else jsonb_build_object(
    'n60', count(*) filter (where not (t ? 'b') and (t->>'p')::int between 60 and 79),
    'n80', count(*) filter (where not (t ? 'b') and (t->>'p')::int between 80 and 99)) end
  from jsonb_array_elements(coalesce(legs, '[]'::jsonb)) l, jsonb_array_elements(l) t
$$;
update public.autodarts_games set summary = summary || pg_temp.bands(visits->'s') where visits ? 's' and not (summary ? 'n60');
update public.autodarts_games set opp = opp || pg_temp.bands(visits->'o') where opp is not null and visits ? 'o' and not (opp ? 'n60');
update public.liga_games set summary = summary || pg_temp.bands(visits->'s') where visits ? 's' and not (summary ? 'n60');
update public.liga_games set opp = opp || pg_temp.bands(visits->'o') where opp is not null and visits ? 'o' and not (opp ? 'n60');

-- Liga-Spieltage: Summe der Einzel, nur wenn alle Einzel des Spieltags Aufnahmen haben
update public.liga_stats ls
set summary = ls.summary || jsonb_build_object('n60', x.n60, 'n80', x.n80)
from (
  select '3k:' || g.match_id || ':' || p as id, count(*) as games,
    sum((g.summary->>'n60')::int) as n60, sum((g.summary->>'n80')::int) as n80
  from public.liga_games g, unnest(g.players) p
  where g.kind = 'einzel' and g.summary ? 'n60'
  group by 1
) x
where x.id = ls.id and x.games = ls.games and not (ls.summary ? 'n60');
