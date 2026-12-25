-- Around the World hatte am 25.12.2026 kurz andere Regeln (1–5 Treffer je Feld). Genau das ist jetzt Around the Clock mit
-- Trefferzahl: gespeicherte Spiele dorthin übernehmen, nichts geht verloren. Zu erkennen sind sie an cfg.hits.
update public.games set type = 'atc' where type = 'atw' and cfg ? 'hits';

-- Geräte mit noch nicht aktualisierter App laden solche Spiele eventuell später hoch
create or replace function public.atw_old_rules() returns trigger
language plpgsql set search_path = public as $$
begin
  new.type := 'atc';
  return new;
end $$;
drop trigger if exists games_atw_old_rules on public.games;
create trigger games_atw_old_rules before insert on public.games
  for each row when (new.type = 'atw' and new.cfg ? 'hits') execute function public.atw_old_rules();
