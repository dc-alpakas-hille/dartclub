-- Neues Trainingsspiel Around the World
alter table public.games drop constraint if exists games_type_check;
alter table public.games add constraint games_type_check check (type in ('x01', 'cri', 'atc', 'atw', 'bob', 'hs', 'c121', 'c170', 'c80'));
