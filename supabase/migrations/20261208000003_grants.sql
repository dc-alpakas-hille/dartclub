-- Neuere Supabase-Projekte vergeben keine automatischen Tabellenrechte mehr.
-- Deshalb alle nötigen Rechte ausdrücklich; die Zeilen-Regeln (RLS) gelten weiterhin.

grant usage on schema public to anon, authenticated, service_role;

-- Edge Functions (Anmeldung, Vereinsgeräte) laufen mit service_role
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant execute on functions to service_role;

-- Angemeldete Mitglieder und Vereinsgeräte (was sie davon sehen/ändern dürfen, regelt RLS)
grant select on public.teams, public.team_members, public.devices, public.matches, public.rsvps,
  public.tournaments, public.games, public.game_players, public.visits, public.tournament_results,
  public.liga_stats to authenticated;
grant insert, update, delete on public.teams, public.team_members, public.matches to authenticated;
grant delete on public.devices to authenticated;
grant insert, update on public.tournaments to authenticated;
grant insert, update, delete on public.tournament_results to authenticated;
-- players: nur ausgewählte Spalten (PIN-Prüfsumme bleibt unsichtbar), siehe Grundschema
grant select (id, name, kind, is_admin, pin_must_change, guest_day, archived, created_at) on public.players to authenticated;
grant update (name, kind, is_admin, archived) on public.players to authenticated;

-- Funktionen, die die App aufruft
grant execute on function public.login_names(text) to anon, authenticated;
grant execute on function public.whoami(), public.current_player(), public.is_admin(), public.is_member(),
  public.verify_pin(uuid, text), public.set_pin(text), public.reset_pin(uuid),
  public.create_player(uuid, text, public.player_kind, text[]), public.convert_guest(uuid),
  public.set_rsvp(text, uuid, text, text), public.save_game(jsonb) to authenticated;
