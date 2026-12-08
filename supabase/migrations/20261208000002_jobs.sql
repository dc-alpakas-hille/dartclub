-- Nächtliche Aufräumarbeiten: Gäste vom Vortag löschen (03:15 UTC)
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('cleanup-guests', '15 3 * * *', $$select public.cleanup_guests()$$);
