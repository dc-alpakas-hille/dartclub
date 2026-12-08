-- 3K-Abgleich: Konfiguration je Mannschaft, Ligastatistik-Schnappschüsse, Fortschritt

alter table public.teams add column if not exists threek_backend text;      -- z. B. 'backend5.3k-darts.com/2k-backend5'
alter table public.teams add column if not exists threek_participant int;   -- Mannschafts-ID bei 3K
alter table public.teams add column if not exists threek_org int;           -- Veranstalter-Nummer im Portal-Link

-- Saison 2026 (öffentliche 3K-Kennungen)
update public.teams set threek_event = 24128, threek_participant = 502942, threek_org = 5,
  threek_backend = 'backend4.3k-darts.com/2k-backend4' where id = 'odl' and threek_event is null;
update public.teams set threek_event = 14950, threek_participant = 217305, threek_org = 6,
  threek_backend = 'backend5.3k-darts.com/2k-backend5' where id = 'mkla' and threek_event is null;
update public.teams set threek_event = 14949, threek_participant = 217330, threek_org = 6,
  threek_backend = 'backend5.3k-darts.com/2k-backend5' where id = 'mklc' and threek_event is null;

-- Ligaweite Statistik und Bestleistungen je Event (für den Bereich „Ligen“)
create table if not exists public.league_snapshots (
  event_id   int  not null,
  kind       text not null check (kind in ('statistics', 'performance', 'meta')),
  team_id    text references public.teams on delete cascade,
  data       jsonb not null,
  fetched_at timestamptz not null default now(),
  primary key (event_id, kind)
);

-- Welche Ligaspiele schon übernommen sind
create table if not exists public.threek_synced (
  match_id  bigint primary key,
  event_id  int not null,
  synced_at timestamptz not null default now()
);

-- Zusatzangaben je Ligawert
alter table public.liga_stats add column if not exists label text;          -- z. B. 'Spieltag 21 · gegen SVE Börninghausen'
alter table public.liga_stats add column if not exists games int not null default 1;

alter table public.league_snapshots enable row level security;
alter table public.threek_synced enable row level security;
create policy read_snapshots on public.league_snapshots for select to authenticated using (public.is_member());

grant select on public.league_snapshots to authenticated;
grant all on public.league_snapshots, public.threek_synced to service_role;
grant select (id, name, league, need, sort, threek_event, threek_org) on public.teams to authenticated;

-- Abgleich-Status für die App (letzter Lauf, Ergebnis)
create or replace function public.sync_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from public.app_settings where key = 'threek_last_sync'), '{}'::jsonb)
$$;
grant execute on function public.sync_status() to authenticated;

-- Neue Kaderspieler aus 3K anlegen (nur für den Abgleich, Start-PIN 1234)
create or replace function public.sync_create_player(p_name text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare pid uuid;
begin
  select id into pid from public.players where lower(name) = lower(trim(p_name)) and not archived;
  if pid is not null then return pid; end if;
  insert into public.players (name, kind, pin_hash, pin_must_change)
  values (trim(p_name), 'liga', crypt('1234', gen_salt('bf')), true) returning id into pid;
  return pid;
end $$;
revoke execute on function public.sync_create_player(text) from public, anon, authenticated;
grant execute on function public.sync_create_player(text) to service_role;
