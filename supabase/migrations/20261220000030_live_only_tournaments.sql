-- Live-Ansicht nur noch für Turnierspiele: Trainingsspiele werden nicht mehr veröffentlicht.
-- live_put ignoriert Spiele ohne Turnier (ältere App-Stände senden sie noch), vorhandene Einträge werden entfernt.
create or replace function public.live_put(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  if coalesce(p->>'tournament_id', '') = '' then
    delete from public.live_games where id = (p->>'id')::uuid;
    return;
  end if;
  insert into public.live_games (id, tournament_id, match_key, type, state, started_at, updated_at, owner)
  values ((p->>'id')::uuid, nullif(p->>'tournament_id', '')::uuid, p->>'match_key', p->>'type', p->'state',
          (p->>'started_at')::timestamptz, now(), auth.uid())
  on conflict (id) do update set state = excluded.state, updated_at = now();
end $$;

delete from public.live_games where tournament_id is null;
