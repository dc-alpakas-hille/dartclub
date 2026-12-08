-- Neue Trainingsspiele 121 und 170
alter table public.games drop constraint if exists games_type_check;
alter table public.games add constraint games_type_check check (type in ('x01', 'cri', 'atc', 'bob', 'hs', 'c121', 'c170'));
