-- 1) Spiele "nur zum Spaß": werden gespeichert, zählen aber nicht in die Statistik
alter table public.games add column if not exists in_stats boolean not null default true;

create or replace function public.save_game(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  gid uuid := (p->>'id')::uuid;
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  insert into public.games (id, type, cfg, source, tournament_id, match_key, winner, started_at, ended_at,
                            complete, input_mode, device, created_by, in_stats)
  values (gid, p->>'type', p->'cfg', coalesce(p->>'source', 'training'),
          (p->>'tournament_id')::uuid, p->>'match_key', (p->>'winner')::uuid,
          (p->>'started_at')::timestamptz, (p->>'ended_at')::timestamptz,
          coalesce((p->>'complete')::boolean, true), p->>'input_mode', p->>'device', public.current_player(),
          coalesce((p->>'in_stats')::boolean, true))
  on conflict (id) do nothing;
  if not found then return; end if;

  insert into public.game_players (game_id, player_id, seat, won, summary)
  select gid, (x->>'player_id')::uuid, (x->>'seat')::int, coalesce((x->>'won')::boolean, false), x->'summary'
    from jsonb_array_elements(p->'players') x;

  insert into public.visits (game_id, seq, player_id, leg, score, darts, darts_thrown, double_darts,
                             bust, finish, rest_before, target)
  select gid, (v->>'seq')::int, (v->>'player_id')::uuid, coalesce((v->>'leg')::int, 0), (v->>'score')::int,
         case when jsonb_typeof(v->'darts') = 'array' then array(select jsonb_array_elements_text(v->'darts')) end,
         coalesce((v->>'darts_thrown')::int, 3), coalesce((v->>'double_darts')::int, 0),
         coalesce((v->>'bust')::boolean, false), coalesce((v->>'finish')::boolean, false),
         (v->>'rest_before')::int, (v->>'target')::int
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


-- 2) Neues Trainingsspiel Check80
alter table public.games drop constraint if exists games_type_check;
alter table public.games add constraint games_type_check check (type in ('x01', 'cri', 'atc', 'bob', 'hs', 'c121', 'c170', 'c80'));

-- 3) Turniere mit offener Anmeldung (wöchentliches Trainingsturnier)
alter table public.tournaments add column if not exists status text not null default 'running';
alter table public.tournaments add column if not exists kind text;
alter table public.tournaments drop constraint if exists tournaments_status_check;
alter table public.tournaments add constraint tournaments_status_check check (status in ('open', 'running'));

-- An- und Abmelden: jedes Mitglied für jeden Spieler (auch am Vereinstablet), solange die Anmeldung offen ist
create or replace function public.tour_register(p_tour uuid, p_player uuid, p_on boolean) returns uuid[]
language plpgsql security definer set search_path = public as $$
declare st text; e uuid[];
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  select status into st from public.tournaments where id = p_tour and not deleted for update;
  if st is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  if st <> 'open' then raise exception 'Das Turnier läuft schon, die Anmeldung ist geschlossen' using errcode = 'P0001'; end if;
  if p_on and not exists (select 1 from public.players where id = p_player and not archived) then
    raise exception 'Spieler nicht gefunden' using errcode = 'P0001';
  end if;
  update public.tournaments
     set entrants = case when not p_on then array_remove(entrants, p_player)
                         when p_player = any(entrants) then entrants
                         else array_append(entrants, p_player) end
   where id = p_tour returning entrants into e;
  return e;
end $$;

-- Format ändern und/oder starten: jedes Mitglied, solange noch kein Ergebnis eingetragen ist
create or replace function public.tour_configure(p_tour uuid, p_cfg jsonb, p_entrants uuid[] default null, p_start boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare t public.tournaments;
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  select * into t from public.tournaments where id = p_tour and not deleted for update;
  if t.id is null then raise exception 'Turnier nicht gefunden' using errcode = 'P0001'; end if;
  if exists (select 1 from public.tournament_results where tournament_id = p_tour and la is not null) then
    raise exception 'Es sind schon Ergebnisse eingetragen, das Format lässt sich nicht mehr ändern' using errcode = 'P0001';
  end if;
  if p_entrants is not null then
    -- neue Reihenfolge (Setzliste) nur mit denselben Teilnehmern
    if (select coalesce(array_agg(x order by x), '{}') from unnest(p_entrants) x)
       is distinct from (select coalesce(array_agg(x order by x), '{}') from unnest(t.entrants) x) then
      raise exception 'Die Teilnehmerliste hat sich gerade geändert, bitte nochmal versuchen' using errcode = 'P0001';
    end if;
    delete from public.tournament_results where tournament_id = p_tour;   -- nur Board-Aufrufe, Ergebnisse gibt es noch keine
  end if;
  update public.tournaments
     set config = p_cfg,
         entrants = coalesce(p_entrants, entrants),
         status = case when p_start then 'running' else status end
   where id = p_tour;
end $$;

-- Jeden Mittwoch ein Trainingsturnier mit offener Anmeldung anlegen (für den nächsten bzw. heutigen Mittwoch)
create or replace function public.ensure_weekly_tournament() returns void
language plpgsql security definer set search_path = public as $$
declare d date := (now() at time zone 'Europe/Berlin')::date;
begin
  d := d + ((3 - extract(isodow from d)::int + 7) % 7);
  if exists (select 1 from public.tournaments where kind = 'weekly' and played_on = d) then return; end if;
  insert into public.tournaments (id, name, played_on, config, entrants, status, kind)
  values (gen_random_uuid(), 'Trainingsturnier ' || to_char(d, 'DD.MM.YYYY'), d,
          jsonb_build_object('fmt', 'liga', 'groups', 2, 'adv', 2,
            'bo', jsonb_build_object('grp', 5, 'r', 5, 'qf', 5, 'sf', 7, 'f', 7),
            'start', 501, 'dout', true, 'boards', coalesce((select (config->>'boards')::int from public.tournaments
              where not deleted order by created_at desc limit 1), 2), 'seed', 'avg', 'auto', true),
          '{}', 'open', 'weekly');
end $$;

revoke execute on function public.tour_register(uuid, uuid, boolean), public.tour_configure(uuid, jsonb, uuid[], boolean),
  public.ensure_weekly_tournament() from public, anon;
grant execute on function public.tour_register(uuid, uuid, boolean), public.tour_configure(uuid, jsonb, uuid[], boolean)
  to authenticated, service_role;
grant execute on function public.ensure_weekly_tournament() to service_role;

select public.ensure_weekly_tournament();
select cron.schedule('weekly-tournament', '5 3 * * *', $$select public.ensure_weekly_tournament()$$);
