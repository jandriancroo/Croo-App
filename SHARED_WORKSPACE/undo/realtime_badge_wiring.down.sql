-- Undo for supabase/migrations/20261229060000_realtime_badge_wiring.sql
-- Stops broadcasting the five tables again. Screens fall back to refreshing on load.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['chat_members','announcement_reads','feed_badges','message_reactions','shift_offers'] LOOP
    IF EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
