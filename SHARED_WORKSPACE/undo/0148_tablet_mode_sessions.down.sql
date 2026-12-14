-- Undo for drizzle/migrations/0148_tablet_mode_sessions.sql
-- Ends + revokes any open tablet sessions first (their auth sessions), then removes everything 0148 added.
-- The app's Open app button then gets an error and the employee stays on the punch clock.
DO $do$
BEGIN
  IF to_regclass('public.tablet_sessions') IS NOT NULL THEN
    DELETE FROM auth.sessions s USING public.tablet_sessions t
     WHERE t.ended_at IS NULL AND t.auth_session_id = s.id;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'tablet-sessions-expire';
  END IF;
END
$do$;
DROP FUNCTION IF EXISTS public.tablet_session_check_code(uuid, text);
DROP FUNCTION IF EXISTS public.tablet_session_record(uuid, uuid, uuid, uuid, integer);
DROP FUNCTION IF EXISTS public.tablet_session_end(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.tablet_sessions_expire();
DROP FUNCTION IF EXISTS public._tablet_session_revoke_auth(uuid);
DROP TABLE IF EXISTS public.tablet_sessions;
DROP TABLE IF EXISTS public.tablet_session_attempts;
DROP TABLE IF EXISTS public.tablet_session_lockouts;
