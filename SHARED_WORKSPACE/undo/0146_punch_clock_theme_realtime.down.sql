-- Undo for drizzle/migrations/0146_punch_clock_theme_realtime.sql
-- The tablet keeps working: it falls back to its 60 s poll + re-read on reconnect / visible.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'location_settings') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.location_settings;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'punch_clock_templates') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.punch_clock_templates;
  END IF;
END
$$;
