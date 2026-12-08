-- Dart-Vereins-App: Grundschema
-- Jede Aufnahme wird einzeln gespeichert (visits). game_players.summary ist ein
-- Zwischenspeicher für schnelle Statistiken und lässt sich jederzeit aus visits neu berechnen.

create extension if not exists pgcrypto;

create type public.player_kind as enum ('liga', 'mitglied', 'gast');

-- ---------------------------------------------------------------- Stammdaten
create table public.teams (
  id            text primary key,              -- z. B. 'odl', 'mkla', 'mklc'
  name          text not null,                 -- 'DC Alpakas Hille'
  league        text not null,                 -- 'ODL Division 1'
  need          int  not null default 4,       -- benötigte Spieler pro Spieltag
  threek_event  int,                           -- Event-ID bei 3K (für den Abgleich)
  threek_team   text,                          -- Mannschaftsname bei 3K
  sort          int  not null default 0
);

create table public.players (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  kind            public.player_kind not null default 'mitglied',
  is_admin        boolean not null default false,
  pin_hash        text,                         -- bcrypt; nie an Clients ausgeliefert
  pin_must_change boolean not null default true,
  auth_user       uuid unique,                  -- zugehöriger Supabase-Auth-Benutzer
  guest_day       date,                         -- nur Gäste: Spieltag
  archived        boolean not null default false,
  created_at      timestamptz not null default now(),
  constraint guest_has_day check (kind <> 'gast' or guest_day is not null)
);
create unique index players_active_name on public.players (lower(name)) where not archived;

create table public.team_members (
  team_id   text not null references public.teams on delete cascade,
  player_id uuid not null references public.players on delete cascade,
  primary key (team_id, player_id)
);

create table public.devices (
  id         uuid primary key default gen_random_uuid(),
  name       text not null,
  auth_user  uuid unique not null,
  created_by uuid references public.players,
  created_at timestamptz not null default now()
);

create table public.app_settings (
  key   text primary key,
  value jsonb not null
);

-- ---------------------------------------------------------------- Ligatermine
create table public.matches (
  id          text primary key,                 -- '3k:<id>' oder eine UUID
  team_id     text not null references public.teams on delete cascade,
  starts_at   timestamptz not null,
  home        boolean not null,
  opponent    text not null,
  venue       text,
  address     text,
  competition text not null default 'Liga',     -- 'Liga' oder 'Pokal'
  source      text not null default 'manual',   -- 'manual' oder '3k'
  updated_at  timestamptz not null default now()
);
create index matches_starts on public.matches (starts_at);

create table public.rsvps (
  match_id   text not null references public.matches on delete cascade,
  player_id  uuid not null references public.players on delete cascade,
  status     text not null check (status in ('y', 'm', 'n')),
  updated_at timestamptz not null default now(),
  primary key (match_id, player_id)
);

-- ---------------------------------------------------------------- Spiele
create table public.tournaments (
  id         uuid primary key,
  name       text not null,
  played_on  date not null,
  config     jsonb not null,                    -- Format, Best-of je Runde, Boards …
  entrants   uuid[] not null,                   -- Teilnehmer in Setzreihenfolge
  created_by uuid references public.players,
  created_at timestamptz not null default now(),
  deleted    boolean not null default false
);

create table public.games (
  id             uuid primary key,              -- vom Gerät erzeugt (offline-fähig, idempotent)
  type           text not null check (type in ('x01', 'cri', 'atc', 'bob')),
  cfg            jsonb not null,
  source         text not null default 'training' check (source in ('training', 'tournament')),
  tournament_id  uuid references public.tournaments on delete set null,
  match_key      text,
  winner         uuid references public.players,
  started_at     timestamptz not null,
  ended_at       timestamptz,
  complete       boolean not null default true, -- false = vorzeitig beendet
  input_mode     text check (input_mode in ('visit', 'darts')),
  device         text,
  created_by     uuid references public.players,
  created_at     timestamptz not null default now()
);
create index games_started on public.games (started_at);

create table public.game_players (
  game_id   uuid not null references public.games on delete cascade,
  player_id uuid not null references public.players on delete cascade,
  seat      int  not null,
  won       boolean not null default false,
  summary   jsonb not null,
  primary key (game_id, player_id)
);
create index game_players_player on public.game_players (player_id);

-- Eine Zeile pro Aufnahme.
create table public.visits (
  game_id      uuid not null references public.games on delete cascade,
  seq          int  not null,                   -- laufende Nummer im Spiel
  player_id    uuid not null references public.players on delete cascade,
  leg          int  not null default 0,
  score        int  not null,                   -- X01: gezählte Punkte (0 bei Bust); Cricket: Marks; ATC/Bob: Treffer
  darts        text[],                          -- Einzeldarts wie {T20,S20,D16,M}; NULL bei Eingabe als Summe
  darts_thrown int  not null default 3,
  double_darts int  not null default 0,         -- Darts aufs Doppel (X01)
  bust         boolean not null default false,
  finish       boolean not null default false,
  rest_before  int,                             -- X01: Rest vor der Aufnahme
  target       int,                             -- ATC/Bob: Zielfeld-Index zu Beginn der Aufnahme
  primary key (game_id, seq)
);
create index visits_player on public.visits (player_id);

create table public.tournament_results (
  tournament_id uuid not null references public.tournaments on delete cascade,
  match_key     text not null,                  -- z. B. 'g0-1-2' oder 'k0-3'
  pa            uuid references public.players,
  pb            uuid references public.players,
  la            int,
  lb            int,
  board         int,
  game_id       uuid,
  updated_at    timestamptz not null default now(),
  primary key (tournament_id, match_key)
);

-- Ligawerte aus 3K, ein Eintrag pro Spieler und Ligaspiel
create table public.liga_stats (
  id         text primary key,
  player_id  uuid not null references public.players on delete cascade,
  team_id    text references public.teams on delete set null,
  played_on  date not null,
  summary    jsonb not null
);
create index liga_stats_player on public.liga_stats (player_id);

create table public.pin_attempts (
  player_id  uuid primary key references public.players on delete cascade,
  failures   int not null default 0,
  locked_until timestamptz
);

-- ---------------------------------------------------------------- Hilfsfunktionen
create function public.current_player() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.players where auth_user = auth.uid() and not archived
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.players where auth_user = auth.uid() and not archived), false)
$$;

create function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.players where auth_user = auth.uid() and not archived)
      or exists (select 1 from public.devices where auth_user = auth.uid())
$$;

-- PIN prüfen, mit Sperre nach 5 Fehlversuchen für 15 Minuten
create function public.check_pin(p_player uuid, p_pin text) returns boolean
language plpgsql security definer set search_path = public, extensions as $$
declare
  h text; a public.pin_attempts;
begin
  select pin_hash into h from public.players where id = p_player and not archived and kind <> 'gast';
  if h is null then return false; end if;
  select * into a from public.pin_attempts where player_id = p_player;
  if a.locked_until is not null and a.locked_until > now() then
    raise exception 'PIN gesperrt bis %', to_char(a.locked_until at time zone 'Europe/Berlin', 'HH24:MI') using errcode = 'P0001';
  end if;
  if crypt(p_pin, h) = h then
    delete from public.pin_attempts where player_id = p_player;
    return true;
  end if;
  insert into public.pin_attempts (player_id, failures) values (p_player, 1)
  on conflict (player_id) do update
    set failures = pin_attempts.failures + 1,
        locked_until = case when pin_attempts.failures + 1 >= 5 then now() + interval '15 minutes' end;
  return false;
end $$;

-- Für Vereinsgeräte: Spieler mit PIN bestätigen, ohne das Gerät umzumelden
create function public.verify_pin(p_player uuid, p_pin text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  return public.check_pin(p_player, p_pin);
end $$;

create function public.set_pin(p_new text) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_new !~ '^\d{4,8}$' then raise exception 'PIN muss aus 4 bis 8 Ziffern bestehen' using errcode = 'P0001'; end if;
  update public.players set pin_hash = crypt(p_new, gen_salt('bf')), pin_must_change = false
   where id = public.current_player();
  if not found then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
end $$;

create function public.reset_pin(p_player uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  update public.players set pin_hash = crypt('1234', gen_salt('bf')), pin_must_change = true where id = p_player and kind <> 'gast';
  delete from public.pin_attempts where player_id = p_player;
end $$;

-- Namen für den Anmeldebildschirm, nur mit Vereinscode
create function public.login_names(p_code text) returns table (id uuid, name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_code is null or p_code <> (select value #>> '{}' from public.app_settings where key = 'club_code') then
    raise exception 'Vereinscode falsch' using errcode = 'P0001';
  end if;
  return query select p.id, p.name from public.players p
   where not p.archived and p.kind <> 'gast' order by p.name;
end $$;

-- Spieler anlegen (Admins) bzw. Gast anlegen (alle Mitglieder und Vereinsgeräte)
create function public.create_player(p_id uuid, p_name text, p_kind public.player_kind, p_teams text[] default '{}')
returns uuid language plpgsql security definer set search_path = public, extensions as $$
begin
  if p_kind = 'gast' then
    if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  elsif not public.is_admin() then
    raise exception 'nur für Admins' using errcode = '42501';
  end if;
  insert into public.players (id, name, kind, pin_hash, pin_must_change, guest_day)
  values (p_id, trim(p_name), p_kind,
          case when p_kind = 'gast' then null else crypt('1234', gen_salt('bf')) end,
          p_kind <> 'gast',
          case when p_kind = 'gast' then (now() at time zone 'Europe/Berlin')::date end)
  on conflict (id) do nothing;
  if p_kind = 'liga' then
    insert into public.team_members (team_id, player_id) select t, p_id from unnest(p_teams) t on conflict do nothing;
  end if;
  return p_id;
end $$;

-- Gast als Vereinsmitglied übernehmen (Admins)
create function public.convert_guest(p_player uuid) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  update public.players set kind = 'mitglied', guest_day = null,
         pin_hash = crypt('1234', gen_salt('bf')), pin_must_change = true
   where id = p_player and kind = 'gast';
end $$;

-- Zusage: eigener Spieler, Admin, oder vom Vereinsgerät mit PIN
-- Gibt 'ok' zurück oder 'pin' bei falscher PIN (ohne Ausnahme, damit der Fehlversuch gezählt bleibt)
create function public.set_rsvp(p_match text, p_player uuid, p_status text, p_pin text default null)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not (p_player = public.current_player() or public.is_admin()) then
    if p_pin is null or not public.is_member() then
      raise exception 'keine Berechtigung' using errcode = '42501';
    end if;
    if not public.check_pin(p_player, p_pin) then return 'pin'; end if;
  end if;
  if not exists (select 1 from public.matches m join public.team_members tm on tm.team_id = m.team_id
                  where m.id = p_match and tm.player_id = p_player) then
    raise exception 'nicht im Kader dieser Mannschaft' using errcode = 'P0001';
  end if;
  if p_status is null then
    delete from public.rsvps where match_id = p_match and player_id = p_player;
  else
    insert into public.rsvps (match_id, player_id, status) values (p_match, p_player, p_status)
    on conflict (match_id, player_id) do update set status = excluded.status, updated_at = now();
  end if;
  return 'ok';
end $$;

-- Ein komplettes Spiel speichern (idempotent über die Spiel-ID)
create function public.save_game(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  gid uuid := (p->>'id')::uuid;
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  insert into public.games (id, type, cfg, source, tournament_id, match_key, winner, started_at, ended_at,
                            complete, input_mode, device, created_by)
  values (gid, p->>'type', p->'cfg', coalesce(p->>'source', 'training'),
          (p->>'tournament_id')::uuid, p->>'match_key', (p->>'winner')::uuid,
          (p->>'started_at')::timestamptz, (p->>'ended_at')::timestamptz,
          coalesce((p->>'complete')::boolean, true), p->>'input_mode', p->>'device', public.current_player())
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

-- Gäste: Statistik am Folgetag löschen, Name bleibt für Turnierbäume erhalten
create function public.cleanup_guests() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with g as (
    update public.players set archived = true
     where kind = 'gast' and not archived and guest_day < (now() at time zone 'Europe/Berlin')::date
    returning id)
  select count(*) into n from g;
  delete from public.visits v using public.players p where v.player_id = p.id and p.kind = 'gast' and p.archived;
  delete from public.game_players gp using public.players p where gp.player_id = p.id and p.kind = 'gast' and p.archived;
  delete from public.games ga where not exists (select 1 from public.game_players gp where gp.game_id = ga.id);
  return n;
end $$;

-- ---------------------------------------------------------------- Zugriffsrechte (RLS)
alter table public.teams              enable row level security;
alter table public.players            enable row level security;
alter table public.team_members       enable row level security;
alter table public.devices            enable row level security;
alter table public.app_settings       enable row level security;
alter table public.matches            enable row level security;
alter table public.rsvps              enable row level security;
alter table public.tournaments        enable row level security;
alter table public.games              enable row level security;
alter table public.game_players       enable row level security;
alter table public.visits             enable row level security;
alter table public.tournament_results enable row level security;
alter table public.liga_stats         enable row level security;
alter table public.pin_attempts       enable row level security;

-- Lesen: alle angemeldeten Mitglieder und Vereinsgeräte
create policy read_teams        on public.teams              for select to authenticated using (public.is_member());
create policy read_players      on public.players            for select to authenticated using (public.is_member());
create policy read_members      on public.team_members       for select to authenticated using (public.is_member());
create policy read_matches      on public.matches            for select to authenticated using (public.is_member());
create policy read_rsvps        on public.rsvps              for select to authenticated using (public.is_member());
create policy read_tournaments  on public.tournaments        for select to authenticated using (public.is_member());
create policy read_games        on public.games              for select to authenticated using (public.is_member());
create policy read_game_players on public.game_players       for select to authenticated using (public.is_member());
create policy read_visits       on public.visits             for select to authenticated using (public.is_member());
create policy read_results      on public.tournament_results for select to authenticated using (public.is_member());
create policy read_liga         on public.liga_stats         for select to authenticated using (public.is_member());
create policy read_devices      on public.devices            for select to authenticated using (public.is_admin());

-- Schreiben: Stammdaten nur Admins
create policy admin_teams    on public.teams        for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_players  on public.players      for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_members  on public.team_members for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_matches  on public.matches      for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_devices  on public.devices      for delete to authenticated using (public.is_admin());

-- Turniere: Mitglieder legen an und tragen Ergebnisse ein; löschen nur Ersteller oder Admin
create policy add_tournament  on public.tournaments for insert to authenticated with check (public.is_member());
create policy edit_tournament on public.tournaments for update to authenticated
  using (public.is_admin() or created_by = public.current_player())
  with check (public.is_admin() or created_by = public.current_player());
create policy add_result  on public.tournament_results for insert to authenticated with check (public.is_member());
create policy edit_result on public.tournament_results for update to authenticated using (public.is_member()) with check (public.is_member());
create policy del_result  on public.tournament_results for delete to authenticated using (public.is_admin());

-- Die PIN-Prüfsumme ist für Clients nie lesbar
revoke all on public.players from anon, authenticated;
grant select (id, name, kind, is_admin, pin_must_change, guest_day, archived, created_at) on public.players to authenticated;
grant update (name, kind, is_admin, archived) on public.players to authenticated;
revoke all on public.pin_attempts, public.app_settings from anon, authenticated;

-- Wer bin ich? (Spieler, Vereinsgerät, Admin)
create function public.whoami() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'player', (select id from public.players where auth_user = auth.uid() and not archived),
    'admin',  public.is_admin(),
    'device', (select name from public.devices where auth_user = auth.uid()))
$$;

revoke execute on function public.check_pin(uuid, text) from public, anon, authenticated;
grant execute on function public.check_pin(uuid, text) to service_role;
revoke execute on function public.cleanup_guests() from public, anon, authenticated;
grant execute on function public.login_names(text) to anon, authenticated;

-- Live-Aktualisierung zwischen Geräten
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.rsvps, public.tournament_results, public.tournaments,
      public.matches, public.players, public.team_members, public.game_players;
  end if;
end $$;
