-- Highscore: 60+ (60–79) und 80+ (80–99) für bereits gespeicherte Spiele aus den Aufnahmen nachtragen
update public.game_players gp
set summary = gp.summary || jsonb_build_object(
  'n60', (select count(*) from public.visits v where v.game_id = gp.game_id and v.player_id = gp.player_id and v.score between 60 and 79),
  'n80', (select count(*) from public.visits v where v.game_id = gp.game_id and v.player_id = gp.player_id and v.score between 80 and 99))
from public.games g
where g.id = gp.game_id and g.type = 'hs' and not (gp.summary ? 'n60');
