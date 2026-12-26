-- Erkennungsquote des Boards (Board-Modus): je Konto, Browser (rig) und Tag gezählte und falsch erkannte Darts.
-- Sehen und ändern kann sie nur das eigene Konto.
create table if not exists public.board_recog (
  account uuid not null default auth.uid(),
  rig     uuid not null,
  day     date not null,
  n       integer not null check (n >= 0),
  bad     integer not null check (bad between 0 and n),
  primary key (account, rig, day)
);
alter table public.board_recog enable row level security;
revoke all on public.board_recog from anon, authenticated;
grant select, insert, update on public.board_recog to authenticated;
grant all on public.board_recog to service_role;
create policy own_board_recog on public.board_recog to authenticated
  using (account = (select auth.uid()) and public.is_member())
  with check (account = (select auth.uid()) and public.is_member());
