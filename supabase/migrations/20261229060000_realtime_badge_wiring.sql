-- Badge wiring: broadcast the tables that screens already listen to.
-- Jordan approved 12/28 ~9:28 PM PT ("Let's get the other queued items"; badge wiring
-- fix, replacing the "Mark all as read" workaround).
--
-- These screens subscribe to changes that were never broadcast, so they only caught up
-- on reload:
--   chat_members         - chat badges + chat list dots (last_read_at when a chat is read,
--                          e.g. read on the phone, badge on the iPad)
--   announcement_reads   - feed "seen" state
--   feed_badges          - feed badges
--   message_reactions    - chat message reactions
--   shift_offers         - open shift card in the feed
-- Write volume on all five is small (12/28: under 1,000 writes per table in ~12 hours).
-- Every broadcast still follows each table's existing read policy; no policy changes.
-- Undo: SHARED_WORKSPACE/undo/realtime_badge_wiring.down.sql

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['chat_members','announcement_reads','feed_badges','message_reactions','shift_offers'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;
