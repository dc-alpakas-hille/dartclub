-- Admins können einzelne App-Spiele löschen (z. B. Testspiele). Aufnahmen und Spielerwerte gehen per cascade mit,
-- ein zugehöriges Turnierergebnis wird entfernt, damit die Partie wieder offen ist.
create or replace function public.delete_game(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'nur für Admins' using errcode = '42501'; end if;
  delete from public.tournament_results where game_id = p_id;
  delete from public.games where id = p_id;
end $$;
revoke execute on function public.delete_game(uuid) from public, anon;
grant execute on function public.delete_game(uuid) to authenticated, service_role;
