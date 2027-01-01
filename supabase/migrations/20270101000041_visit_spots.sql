-- Heatmap: Einstichstelle je Dart aus dem Board-Modus, in mm ab Bullmitte (x nach rechts, y nach oben).
-- [[3,101],null,[-12,98]]: in Wurfreihenfolge, auch nach Check oder Überwerfen; null = nicht oder falsch erkannt.
-- Gespeichert bei der Aufnahme, damit Sichtbarkeit, Zusammenführen und Löschen wie bisher gelten.
alter table public.visits add column if not exists spots jsonb;
create index if not exists visits_spots on public.visits (player_id) where spots is not null;

-- save_game wie in 20261225000035_own_players.sql, zusätzlich mit spots
create or replace function public.save_game(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  gid uuid := (p->>'id')::uuid;
  own uuid;   -- Besitzer der eigenen Spieler in diesem Spiel
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  select pl.owner into own from public.players pl
   where pl.owner is not null and pl.id in (select (x->>'player_id')::uuid from jsonb_array_elements(p->'players') x)
   order by (pl.owner is distinct from public.current_player()) desc limit 1;
  if own is not null and own is distinct from public.current_player() then
    raise exception 'Eigene Spieler kann nur einsetzen, wer sie angelegt hat' using errcode = '42501';
  end if;
  insert into public.games (id, type, cfg, source, tournament_id, match_key, winner, started_at, ended_at,
                            complete, input_mode, device, created_by, in_stats, private_by)
  values (gid, p->>'type', p->'cfg', coalesce(p->>'source', 'training'),
          (p->>'tournament_id')::uuid, p->>'match_key', (p->>'winner')::uuid,
          (p->>'started_at')::timestamptz, (p->>'ended_at')::timestamptz,
          coalesce((p->>'complete')::boolean, true), p->>'input_mode', p->>'device', public.current_player(),
          coalesce((p->>'in_stats')::boolean, true), own)
  on conflict (id) do nothing;
  if not found then return; end if;

  insert into public.game_players (game_id, player_id, seat, won, summary)
  select gid, (x->>'player_id')::uuid, (x->>'seat')::int, coalesce((x->>'won')::boolean, false), x->'summary'
    from jsonb_array_elements(p->'players') x;

  insert into public.visits (game_id, seq, player_id, leg, score, darts, darts_thrown, double_darts,
                             bust, finish, rest_before, target, spots)
  select gid, (v->>'seq')::int, (v->>'player_id')::uuid, coalesce((v->>'leg')::int, 0), (v->>'score')::int,
         case when jsonb_typeof(v->'darts') = 'array' then array(select jsonb_array_elements_text(v->'darts')) end,
         coalesce((v->>'darts_thrown')::int, 3), coalesce((v->>'double_darts')::int, 0),
         coalesce((v->>'bust')::boolean, false), coalesce((v->>'finish')::boolean, false),
         (v->>'rest_before')::int, (v->>'target')::int,
         case when jsonb_typeof(v->'spots') = 'array' then v->'spots' end
    from jsonb_array_elements(p->'visits') v;

  if p ? 'result' and (p->>'tournament_id') is not null then
    insert into public.tournament_results (tournament_id, match_key, pa, pb, la, lb, game_id)
    values ((p->>'tournament_id')::uuid, p->>'match_key', (p#>>'{result,pa}')::uuid, (p#>>'{result,pb}')::uuid,
            (p#>>'{result,la}')::int, (p#>>'{result,lb}')::int, gid)
    on conflict (tournament_id, match_key) do update
      set pa = excluded.pa, pb = excluded.pb, la = excluded.la, lb = excluded.lb,
          game_id = excluded.game_id, updated_at = now()
      where public.tournament_results.la is null;
  end if;
end $$;
