-- Aufstellung: Aushilfen aus anderen Mannschaften des Vereins zulassen.
-- Ob ein Einsatz nach Ligaregelwerk erlaubt ist, prüft die App (Regel-Check) und warnt.
create or replace function public.set_lineup(p_match text, p_player uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_manage_match(p_match) then
    raise exception 'nur Kapitäne oder Admins' using errcode = '42501';
  end if;
  if p_on and not exists (select 1 from public.team_members tm join public.teams t on t.id = tm.team_id
                          where tm.player_id = p_player and not t.archived) then
    raise exception 'Spieler steht in keinem Mannschaftskader' using errcode = 'P0001';
  end if;
  if p_on then
    insert into public.lineups (match_id, player_id, set_by) values (p_match, p_player, public.current_player())
    on conflict (match_id, player_id) do update set set_by = excluded.set_by, updated_at = now();
  else
    delete from public.lineups where match_id = p_match and player_id = p_player;
  end if;
end $$;
