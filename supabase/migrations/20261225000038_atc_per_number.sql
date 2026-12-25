-- Around the Clock: Darts und Treffer je Zahl für bereits gespeicherte Spiele aus den Aufnahmen nachtragen (wie atcPer in
-- src/domain/engine.ts). Spiele, in denen die Reihenfolge der Darts nicht bekannt ist, bekommen kein „per“.
do $$
declare
  r record; v record; k int; hits int; need int; i int; hit boolean; ok boolean; d int[]; h int[]; per jsonb;
begin
  for r in select gp.game_id, gp.player_id, g.cfg from public.game_players gp join public.games g on g.id = gp.game_id
           where g.type = 'atc' and not (gp.summary ? 'per') loop
    need := coalesce((r.cfg->>'hits')::int, 1); hits := 0; ok := true;
    d := array_fill(0, array[21]); h := array_fill(0, array[21]);
    for v in select score, darts, darts_thrown from public.visits where game_id = r.game_id and player_id = r.player_id order by seq loop
      if v.darts is null and v.score > 0 and v.score < v.darts_thrown then ok := false; exit; end if;
      for k in 1 .. v.darts_thrown loop
        exit when hits >= 21 * need;
        i := hits / need + 1;
        hit := case when v.darts is null then v.score > 0 else coalesce(v.darts[k], 'M') <> 'M' end;
        d[i] := d[i] + 1;
        if hit then h[i] := h[i] + 1; hits := hits + 1; end if;
      end loop;
    end loop;
    per := null;
    if ok then
      select jsonb_agg(jsonb_build_array(case when n = 21 then 25 else n end, d[n], h[n]) order by n) into per
      from generate_series(1, 21) n where d[n] > 0;
    end if;
    update public.game_players set summary = summary || jsonb_build_object('need', need, 'v', r.cfg->>'v')
      || case when per is null then '{}'::jsonb else jsonb_build_object('per', per) end
    where game_id = r.game_id and player_id = r.player_id;
  end loop;
end $$;
