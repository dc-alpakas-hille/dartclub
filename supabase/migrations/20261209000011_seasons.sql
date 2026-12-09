-- Mannschaften & Saisons pflegen: Admins legen Mannschaften an, stellen sie auf eine neue 3K-Saison um
-- oder lösen sie auf. Frühere Saisons bleiben unter "Ligen" als Archiv auswählbar.
alter table public.teams add column if not exists archived boolean not null default false;
alter table public.teams add column if not exists roster_reset boolean not null default false;
grant select (archived, threek_participant, threek_backend) on public.teams to authenticated;

create table if not exists public.league_seasons (
  event_id    int primary key,
  team_id     text references public.teams on delete set null,
  label       text not null,
  archived_at timestamptz not null default now()
);
alter table public.league_seasons enable row level security;
drop policy if exists read_seasons on public.league_seasons;
create policy read_seasons on public.league_seasons for select to authenticated using (public.is_member());
grant select on public.league_seasons to authenticated;
grant all on public.league_seasons to service_role;

-- Mannschaft anlegen oder ändern. Wechselt die 3K-Liga, wandert die alte ins Archiv und beim nächsten
-- Abgleich wird der Kader aus der neuen Saison übernommen (Spieler, die dort fehlen, fliegen aus dem Kader).
create or replace function public.team_save(
  p_id text, p_name text, p_league text, p_need int,
  p_backend text, p_event int, p_participant int, p_org int, p_old_label text default null
) returns text language plpgsql security definer set search_path = public as $$
declare t public.teams; nid text; base text; k int := 1;
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_league), '') = '' then
    raise exception 'Name und Liga angeben' using errcode = 'P0001';
  end if;
  if p_event is not null and exists (select 1 from public.teams where threek_event = p_event and id is distinct from p_id and not archived) then
    raise exception 'Diese 3K-Liga ist schon einer anderen Mannschaft zugeordnet' using errcode = 'P0001';
  end if;
  if p_id is null then
    base := trim(both '-' from regexp_replace(lower(p_league), '[^a-z0-9]+', '-', 'g'));
    if base = '' then base := 'team'; end if;
    nid := base;
    while exists (select 1 from public.teams where id = nid) loop k := k + 1; nid := base || '-' || k; end loop;
    insert into public.teams (id, name, league, need, threek_backend, threek_event, threek_participant, threek_org, sort)
    values (nid, trim(p_name), trim(p_league), greatest(1, coalesce(p_need, 4)), p_backend, p_event, p_participant, p_org,
            coalesce((select max(sort) + 1 from public.teams), 0));
    return nid;
  end if;
  select * into t from public.teams where id = p_id for update;
  if t.id is null then raise exception 'Mannschaft nicht gefunden' using errcode = 'P0001'; end if;
  if t.threek_event is not null and p_event is distinct from t.threek_event then
    insert into public.league_seasons (event_id, team_id, label)
    values (t.threek_event, t.id, coalesce(nullif(trim(p_old_label), ''), t.league || ' (frühere Saison)'))
    on conflict (event_id) do update set label = excluded.label;
  end if;
  update public.teams set name = trim(p_name), league = trim(p_league), need = greatest(1, coalesce(p_need, 4)),
    threek_backend = p_backend, threek_event = p_event, threek_participant = p_participant, threek_org = p_org,
    roster_reset = roster_reset or (p_event is not null and p_event is distinct from t.threek_event)
  where id = p_id;
  return p_id;
end $$;

-- Mannschaft auflösen (oder wiederherstellen): verschwindet aus Terminen, Filtern und Abgleich, Daten bleiben
create or replace function public.team_archive(p_id text, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare t public.teams;
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  select * into t from public.teams where id = p_id;
  if t.id is null then raise exception 'Mannschaft nicht gefunden' using errcode = 'P0001'; end if;
  if p_on and t.threek_event is not null then
    insert into public.league_seasons (event_id, team_id, label) values (t.threek_event, t.id, t.league)
    on conflict (event_id) do nothing;
  end if;
  update public.teams set archived = p_on where id = p_id;
end $$;

revoke execute on function public.team_save(text, text, text, int, text, int, int, int, text), public.team_archive(text, boolean) from public, anon;
grant execute on function public.team_save(text, text, text, int, text, int, int, int, text), public.team_archive(text, boolean) to authenticated, service_role;
