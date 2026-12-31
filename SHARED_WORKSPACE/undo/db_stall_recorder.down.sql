-- =====================================================================
-- RC-216  Fast undo for the database stall recorder.
-- Removes ONLY the recorder: its one job, its functions and its tables.
-- Safe to run more than once. Touches nothing else.
-- =====================================================================
SET lock_timeout = '5s';

-- 1. Stop the schedule (only the job named db-stall-recorder).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'db-stall-recorder') THEN
    PERFORM cron.unschedule('db-stall-recorder');
  END IF;
END $$;

-- 2. End a recorder run that is in progress right now (it names itself).
SELECT pg_terminate_backend(pid)
  FROM pg_stat_activity
 WHERE application_name = 'db-stall-recorder'
   AND query ILIKE '%db_stall_recorder_run%'
   AND pid <> pg_backend_pid();

-- 3. Drop the recorder's routines.
DROP PROCEDURE IF EXISTS public.db_stall_recorder_run();
DROP FUNCTION  IF EXISTS public.db_stall_digest(integer);
DROP FUNCTION  IF EXISTS public.db_stall_source(text, text, text);
DROP FUNCTION  IF EXISTS public.db_stall_normalize(text);
DROP FUNCTION  IF EXISTS public.db_stall_pt(timestamptz);

-- 4. Drop the recorder's tables (no CASCADE: nothing else may depend on them).
DROP TABLE IF EXISTS public.db_stall_activity;
DROP TABLE IF EXISTS public.db_stall_readings;
DROP TABLE IF EXISTS public.db_stall_episodes;
DROP TABLE IF EXISTS public.db_stall_minutes;
DROP TABLE IF EXISTS public.db_stall_gaps;
DROP TABLE IF EXISTS public.db_stall_failed_jobs;
DROP TABLE IF EXISTS public.db_stall_heartbeat;

RESET lock_timeout;
