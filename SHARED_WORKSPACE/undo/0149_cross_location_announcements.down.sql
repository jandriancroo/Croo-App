-- Undo for drizzle/migrations/0149_cross_location_announcements.sql
-- Removes multi-store targets. Posts themselves stay (each keeps its home store, so it falls back to a
-- normal single-store post). The app falls back to the single-store path when the RPC is missing.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'announcement_post_locations'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.announcement_post_locations;
  END IF;
END $$;

DROP POLICY IF EXISTS "Target store members mark posts read" ON public.announcement_reads;
DROP POLICY IF EXISTS "Target store members view post reads" ON public.announcement_reads;
DROP POLICY IF EXISTS "Posts readable at target stores" ON public.announcement_posts;

DROP FUNCTION IF EXISTS public.announcement_post_recipients(uuid);
DROP FUNCTION IF EXISTS public.create_announcement_post(uuid, uuid[], uuid, uuid, boolean, boolean, text, text, jsonb, boolean);
DROP TABLE IF EXISTS public.announcement_post_locations;
DROP FUNCTION IF EXISTS public._is_announcement_post_author(uuid, uuid);
DROP FUNCTION IF EXISTS public._announcement_post_visible_via_targets(uuid, uuid);
DROP FUNCTION IF EXISTS public._announcement_target_row_ok(uuid, uuid, text);
DROP FUNCTION IF EXISTS public._announcement_target_allowed(uuid, uuid, uuid);
DROP FUNCTION IF EXISTS public._announcement_post_audience(uuid);
