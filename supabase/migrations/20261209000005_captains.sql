-- Kapitäne je Mannschaft: dürfen für Spieler ihres Teams zu-/absagen und die Aufstellung markieren
alter table public.team_members add column if not exists captain boolean not null default false;

create table if not exists public.lineups (
  match_id   text not null references public.matches on delete cascade,
  player_id  uuid not null references public.players on delete cascade,
  set_by     uuid references public.players,
  updated_at timestamptz not null default now(),
  primary key (match_id, player_id)
);
alter table public.lineups enable row level security;
drop policy if exists read_lineups on public.lineups;
create policy read_lineups on public.lineups for select to authenticated using (public.is_member());
grant select on public.lineups to authenticated;
grant all on public.lineups to service_role;

create or replace function public.is_captain(p_team text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.team_members
                  where team_id = p_team and captain and player_id = public.current_player());
$$;

-- darf der aktuelle Nutzer diesen Termin für andere verwalten?
create or replace function public.can_manage_match(p_match text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (select 1 from public.matches m where m.id = p_match and public.is_captain(m.team_id));
$$;

create or replace function public.set_rsvp(p_match text, p_player uuid, p_status text, p_pin text default null)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not (p_player = public.current_player() or public.can_manage_match(p_match)) then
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

create or replace function public.set_lineup(p_match text, p_player uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_match(p_match) then
    raise exception 'nur Kapitäne oder Admins' using errcode = '42501';
  end if;
  if not exists (select 1 from public.matches m join public.team_members tm on tm.team_id = m.team_id
                  where m.id = p_match and tm.player_id = p_player) then
    raise exception 'nicht im Kader dieser Mannschaft' using errcode = 'P0001';
  end if;
  if p_on then
    insert into public.lineups (match_id, player_id, set_by) values (p_match, p_player, public.current_player())
    on conflict (match_id, player_id) do update set set_by = excluded.set_by, updated_at = now();
  else
    delete from public.lineups where match_id = p_match and player_id = p_player;
  end if;
end $$;

create or replace function public.set_captain(p_team text, p_player uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  update public.team_members set captain = p_on where team_id = p_team and player_id = p_player;
  if not found then raise exception 'nicht im Kader dieser Mannschaft' using errcode = 'P0001'; end if;
end $$;

revoke execute on function public.is_captain(text), public.can_manage_match(text),
  public.set_lineup(text, uuid, boolean), public.set_captain(text, uuid, boolean) from public, anon;
grant execute on function public.is_captain(text), public.can_manage_match(text),
  public.set_lineup(text, uuid, boolean), public.set_captain(text, uuid, boolean) to authenticated, service_role;

do $$ begin
  alter publication supabase_realtime add table public.lineups;
exception when duplicate_object then null; when undefined_object then null; end $$;
