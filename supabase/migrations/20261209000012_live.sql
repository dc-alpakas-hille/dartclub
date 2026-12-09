-- Live-Spielstände: das zählende Gerät schreibt nach jeder Aufnahme den aktuellen Stand,
-- alle Mitglieder sehen laufende Spiele (Turnier und Training, nicht "Nur zum Spaß").
create table if not exists public.live_games (
  id            uuid primary key,
  tournament_id uuid,
  match_key     text,
  type          text not null,
  state         jsonb not null,
  started_at    timestamptz,
  updated_at    timestamptz not null default now(),
  owner         uuid default auth.uid()
);
create index if not exists live_games_tour on public.live_games (tournament_id);
alter table public.live_games enable row level security;
drop policy if exists read_live on public.live_games;
create policy read_live on public.live_games for select to authenticated using (public.is_member());
grant select on public.live_games to authenticated;
grant all on public.live_games to service_role;

create or replace function public.live_put(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  insert into public.live_games (id, tournament_id, match_key, type, state, started_at, updated_at, owner)
  values ((p->>'id')::uuid, nullif(p->>'tournament_id', '')::uuid, p->>'match_key', p->>'type', p->'state',
          (p->>'started_at')::timestamptz, now(), auth.uid())
  on conflict (id) do update set state = excluded.state, updated_at = now();
end $$;

create or replace function public.live_end(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member() then raise exception 'nicht angemeldet' using errcode = '42501'; end if;
  delete from public.live_games where id = p_id;
end $$;

revoke execute on function public.live_put(jsonb), public.live_end(uuid) from public, anon;
grant execute on function public.live_put(jsonb), public.live_end(uuid) to authenticated, service_role;

-- abgebrochene Geräte: Live-Stände ohne Aktualisierung seit 6 Stunden aufräumen
select cron.schedule('live-cleanup', '20 * * * *', $$delete from public.live_games where updated_at < now() - interval '6 hours'$$);

do $$ begin
  alter publication supabase_realtime add table public.live_games;
exception when duplicate_object then null; when undefined_object then null; end $$;
