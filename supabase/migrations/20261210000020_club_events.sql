-- Vereinstermine für alle (Jahreshauptversammlung, Weihnachtsfeier …) mit optionaler Zu-/Absage
create table if not exists public.club_events (
  id          uuid primary key,
  title       text not null,
  starts_at   timestamptz not null,
  ends_at     timestamptz,
  location    text,
  details     text,
  rsvp        boolean not null default true,
  created_by  uuid references public.players on delete set null,
  updated_at  timestamptz not null default now()
);
create index if not exists club_events_starts on public.club_events (starts_at);
create table if not exists public.event_rsvps (
  event_id   uuid not null references public.club_events on delete cascade,
  player_id  uuid not null references public.players on delete cascade,
  status     text not null check (status in ('y', 'm', 'n')),
  updated_at timestamptz not null default now(),
  primary key (event_id, player_id)
);
alter table public.club_events enable row level security;
alter table public.event_rsvps enable row level security;
drop policy if exists read_events on public.club_events;
create policy read_events on public.club_events for select to authenticated using (public.is_member());
drop policy if exists read_event_rsvps on public.event_rsvps;
create policy read_event_rsvps on public.event_rsvps for select to authenticated using (public.is_member());
grant select on public.club_events, public.event_rsvps to authenticated;
grant all on public.club_events, public.event_rsvps to service_role;

create or replace function public.event_save(p jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  if coalesce(trim(p->>'title'), '') = '' then raise exception 'Bitte einen Titel angeben' using errcode = 'P0001'; end if;
  insert into public.club_events (id, title, starts_at, ends_at, location, details, rsvp, created_by, updated_at)
  values ((p->>'id')::uuid, trim(p->>'title'), (p->>'starts_at')::timestamptz, nullif(p->>'ends_at', '')::timestamptz,
          nullif(trim(p->>'location'), ''), nullif(trim(p->>'details'), ''), coalesce((p->>'rsvp')::boolean, true), public.current_player(), now())
  on conflict (id) do update set title = excluded.title, starts_at = excluded.starts_at, ends_at = excluded.ends_at,
    location = excluded.location, details = excluded.details, rsvp = excluded.rsvp, updated_at = now();
end $$;

create or replace function public.event_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  delete from public.club_events where id = p_id;
end $$;

-- eigene Antwort; Admins auch für andere, am Vereinsgerät mit PIN
create or replace function public.event_rsvp(p_event uuid, p_player uuid, p_status text, p_pin text default null)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not (p_player = public.current_player() or public.is_admin()) then
    if p_pin is null or not public.is_member() then raise exception 'keine Berechtigung' using errcode = '42501'; end if;
    if not public.check_pin(p_player, p_pin) then return 'pin'; end if;
  end if;
  if not exists (select 1 from public.club_events where id = p_event and rsvp) then
    raise exception 'Für diesen Termin gibt es keine Zusage' using errcode = 'P0001';
  end if;
  if p_status is null then
    delete from public.event_rsvps where event_id = p_event and player_id = p_player;
  else
    insert into public.event_rsvps (event_id, player_id, status) values (p_event, p_player, p_status)
    on conflict (event_id, player_id) do update set status = excluded.status, updated_at = now();
  end if;
  return 'ok';
end $$;

revoke execute on function public.event_save(jsonb), public.event_delete(uuid), public.event_rsvp(uuid, uuid, text, text) from public, anon;
grant execute on function public.event_save(jsonb), public.event_delete(uuid), public.event_rsvp(uuid, uuid, text, text) to authenticated, service_role;

do $$ begin
  alter publication supabase_realtime add table public.club_events, public.event_rsvps;
exception when duplicate_object then null; when undefined_object then null; end $$;
