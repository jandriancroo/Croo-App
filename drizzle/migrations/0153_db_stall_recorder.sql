-- lovable-cron-fallback-reviewed: once-a-minute stall recorder approved by Jordan, 2026-12-26 3:34 PM PT
-- =====================================================================
-- RC-216  Database stall recorder  (DRAFT - NOT APPLIED ANYWHERE)
--
-- What it does
--   One scheduled job ("db-stall-recorder", every minute) calls
--   public.db_stall_recorder_run(). That call stays awake about 58 seconds
--   and takes a reading every 5 seconds, committing after each one.
--   Detail is saved only when a reading is notable; one summary row is
--   saved per minute. The same job also copies newly failed scheduled
--   jobs out of cron.job_run_details and deletes recorder data older
--   than 7 days. Nothing is emailed or sent anywhere.
--
-- Connections: at most ONE, guaranteed by a session advisory lock.
-- Retention:   7 days for every recorder table.
-- Undo:        SHARED_WORKSPACE/undo/db_stall_recorder.down.sql
--
-- Does not touch any existing table, function, job, schedule or command.
-- Stores no literal values from queries (they are replaced with "?") and
-- never stores a scheduled job's command text.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tables (private: RLS on, no policies, service_role read only)
-- ---------------------------------------------------------------------

-- One row, updated on every tick. Lets the next run see when we stopped.
CREATE TABLE public.db_stall_heartbeat (
  id                 boolean PRIMARY KEY DEFAULT true CHECK (id),
  last_run_started_at timestamptz,
  last_tick_at        timestamptz,
  last_run_ended_at   timestamptz,
  last_failed_runid   bigint,
  last_cleanup_at     timestamptz
);
INSERT INTO public.db_stall_heartbeat (id) VALUES (true);

-- One row per recorder run (one per minute).
CREATE TABLE public.db_stall_minutes (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  minute_start     timestamptz NOT NULL,
  run_started_at   timestamptz NOT NULL,
  run_ended_at     timestamptz NOT NULL,
  ticks            integer NOT NULL,
  notable_ticks    integer NOT NULL,
  late_ticks       integer NOT NULL,
  max_late_ms      integer NOT NULL,
  max_commit_ms    integer NOT NULL,
  max_read_ms      integer NOT NULL,
  max_connections  integer NOT NULL,
  max_active       integer NOT NULL,
  max_lock_waiters integer NOT NULL,
  max_idle_in_tx   integer NOT NULL,
  max_stmt_secs    numeric(10,1) NOT NULL,
  reading_errors   integer NOT NULL,
  last_error       text,
  housekeeping_note text
);
CREATE INDEX db_stall_minutes_minute_idx ON public.db_stall_minutes (minute_start);

-- A run of notable readings close together in time.
CREATE TABLE public.db_stall_episodes (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at       timestamptz NOT NULL,
  last_seen_at     timestamptz NOT NULL,
  reading_count    integer NOT NULL DEFAULT 1,
  reasons          text[] NOT NULL,
  max_late_ms      integer NOT NULL DEFAULT 0,
  max_commit_ms    integer NOT NULL DEFAULT 0,
  max_connections  integer NOT NULL DEFAULT 0,
  max_active       integer NOT NULL DEFAULT 0,
  max_lock_waiters integer NOT NULL DEFAULT 0,
  max_stmt_secs    numeric(10,1) NOT NULL DEFAULT 0
);
CREATE INDEX db_stall_episodes_last_seen_idx ON public.db_stall_episodes (last_seen_at);

-- Notable readings only.
CREATE TABLE public.db_stall_readings (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  taken_at      timestamptz NOT NULL,
  episode_id    bigint,
  tick_no       integer NOT NULL,
  reasons       text[] NOT NULL,
  late_ms       integer NOT NULL,
  commit_ms     integer NOT NULL,
  read_ms       integer NOT NULL,
  connections   integer NOT NULL,
  active        integer NOT NULL,
  lock_waiters  integer NOT NULL,
  idle_in_tx    integer NOT NULL,
  stmt_secs     numeric(10,1) NOT NULL,
  idle_tx_secs  numeric(10,1) NOT NULL
);
CREATE INDEX db_stall_readings_taken_idx   ON public.db_stall_readings (taken_at);
CREATE INDEX db_stall_readings_episode_idx ON public.db_stall_readings (episode_id);

-- What was running at a notable reading (busy sessions and blockers only).
CREATE TABLE public.db_stall_activity (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reading_id       bigint NOT NULL REFERENCES public.db_stall_readings(id) ON DELETE CASCADE,
  taken_at         timestamptz NOT NULL,
  episode_id       bigint,
  pid              integer NOT NULL,
  role_name        text,
  application_name text,
  source           text NOT NULL,
  backend_type     text,
  state            text,
  wait_event_type  text,
  wait_event       text,
  stmt_secs        numeric(10,1),
  xact_secs        numeric(10,1),
  query_id         bigint,
  query_norm       text,
  blocked_by       integer[]
);
CREATE INDEX db_stall_activity_reading_idx ON public.db_stall_activity (reading_id);
CREATE INDEX db_stall_activity_taken_idx   ON public.db_stall_activity (taken_at);

-- Times the recorder itself was not running.
CREATE TABLE public.db_stall_gaps (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  gap_start   timestamptz NOT NULL,
  gap_end     timestamptz NOT NULL,
  gap_seconds integer NOT NULL
);
CREATE INDEX db_stall_gaps_end_idx ON public.db_stall_gaps (gap_end);

-- Failed scheduled jobs, copied before the 24-hour cleanup removes them.
-- The job's command text is deliberately NOT copied.
CREATE TABLE public.db_stall_failed_jobs (
  runid          bigint PRIMARY KEY,
  jobid          bigint,
  jobname        text,
  status         text,
  return_message text,
  start_time     timestamptz,
  end_time       timestamptz,
  copied_at      timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX db_stall_failed_jobs_copied_idx ON public.db_stall_failed_jobs (copied_at);

REVOKE ALL ON public.db_stall_heartbeat, public.db_stall_minutes, public.db_stall_episodes,
              public.db_stall_readings, public.db_stall_activity, public.db_stall_gaps,
              public.db_stall_failed_jobs
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.db_stall_heartbeat, public.db_stall_minutes, public.db_stall_episodes,
                public.db_stall_readings, public.db_stall_activity, public.db_stall_gaps,
                public.db_stall_failed_jobs
  TO service_role;

ALTER TABLE public.db_stall_heartbeat   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.db_stall_minutes     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.db_stall_episodes    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.db_stall_readings    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.db_stall_activity    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.db_stall_gaps        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.db_stall_failed_jobs ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: only the owner (the recorder) and service_role get in.

-- ---------------------------------------------------------------------
-- 2. Small helpers
-- ---------------------------------------------------------------------

-- Query text with every literal value replaced by "?", trimmed to 300 chars.
CREATE FUNCTION public.db_stall_normalize(_q text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
  SELECT left(
    regexp_replace(
      regexp_replace(
        regexp_replace(coalesce(_q, ''), '''(?:[^'']|'''')*''', '?', 'g'),
        '\m\d+(\.\d+)?\M', '?', 'g'),
      '\s+', ' ', 'g'),
    300);
$fn$;

-- Where a session came from. 'admin_sql' = a hand-run query.
CREATE FUNCTION public.db_stall_source(_app text, _role text, _backend_type text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
  SELECT CASE
    WHEN _backend_type IS DISTINCT FROM 'client backend' THEN coalesce(_backend_type, 'unknown')
    WHEN _app = 'mgmt-api' OR _app ILIKE '%dashboard%' OR _app ILIKE '%postgres-meta%'
      OR _app ILIKE 'psql%' OR _app ILIKE '%pgadmin%' OR _app ILIKE '%dbeaver%'
      OR _app ILIKE '%tableplus%' OR _app ILIKE '%datagrip%'      THEN 'admin_sql'
    WHEN _app ILIKE 'pg_cron%'                                    THEN 'scheduled_job'
    WHEN _app ILIKE 'postgrest%'                                  THEN 'app_api'
    WHEN _app ILIKE 'realtime%'                                   THEN 'realtime'
    WHEN _app ILIKE '%storage%'                                   THEN 'storage'
    WHEN _app ILIKE 'pg_net%'                                     THEN 'pg_net'
    WHEN _role = 'supabase_auth_admin'                            THEN 'auth'
    WHEN _app ILIKE 'supavisor%' OR _role = 'pgbouncer'           THEN 'pooler'
    ELSE 'other'
  END;
$fn$;

-- Pacific time, readable.
CREATE FUNCTION public.db_stall_pt(_t timestamptz)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
  SELECT to_char(_t AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM-DD HH12:MI:SS AM');
$fn$;

-- ---------------------------------------------------------------------
-- 3. The recorder
--    Must be called as a single top-level statement:
--        CALL public.db_stall_recorder_run()
--    (it commits between ticks, so it cannot run inside a transaction
--    block, and it cannot be SECURITY DEFINER or carry a SET clause).
-- ---------------------------------------------------------------------
CREATE PROCEDURE public.db_stall_recorder_run()
LANGUAGE plpgsql
AS $proc$
DECLARE
  c_lock_key     constant bigint  := 7216202612;   -- RC-216 recorder lock
  c_run_secs     constant numeric := 58;           -- stay awake about this long
  c_tick_secs    constant numeric := 5;            -- one reading every 5 s
  c_late_ms      constant integer := 2000;         -- tick/commit/read slower than this is notable
  c_stmt_secs    constant numeric := 5;            -- statement running longer than this is notable
  c_many_active  constant integer := 15;           -- this many busy sessions is notable
  c_gap_secs     constant numeric := 20;           -- silence longer than this is a recorder gap
  c_keep         constant interval := interval '7 days';
  c_detail_rows  constant integer := 40;

  v_pid        integer := pg_backend_pid();
  v_start      timestamptz;
  v_hb         record;
  v_tick       integer := 0;
  v_t0         timestamptz;
  v_prev_tick  timestamptz;
  v_before     timestamptz;
  v_planned    numeric;
  v_remaining  numeric;
  v_late_ms    integer := 0;
  v_commit_ms  integer := 0;
  v_read_ms    integer := 0;
  v_conn       integer; v_active integer; v_lockw integer; v_idle_tx integer;
  v_stmt_secs  numeric; v_idle_tx_secs numeric;
  v_reasons    text[];
  v_episode    bigint;
  v_reading    bigint;
  v_long_only_saved integer := 0;

  s_notable integer := 0; s_late integer := 0; s_errors integer := 0;
  s_max_late integer := 0; s_max_commit integer := 0; s_max_read integer := 0;
  s_max_conn integer := 0; s_max_active integer := 0; s_max_lockw integer := 0;
  s_max_idle_tx integer := 0; s_max_stmt numeric := 0;
  s_last_error text; s_note text;
  v_mark bigint; v_max bigint; v_n integer;
BEGIN
  -- Overlap guard: a session lock that survives the commits below. If an
  -- earlier run still holds it, leave at once without doing anything.
  IF NOT pg_try_advisory_lock(c_lock_key) THEN
    RETURN;
  END IF;

  PERFORM set_config('application_name', 'db-stall-recorder', false);
  PERFORM set_config('lock_timeout', '2s', false);   -- never queue behind a lock

  v_start := clock_timestamp();

  -- Gap check: how long since the recorder last ticked?
  BEGIN
    SELECT * INTO v_hb FROM public.db_stall_heartbeat WHERE id;
    IF v_hb.last_tick_at IS NOT NULL
       AND extract(epoch FROM v_start - v_hb.last_tick_at) > c_gap_secs THEN
      INSERT INTO public.db_stall_gaps (gap_start, gap_end, gap_seconds)
      VALUES (v_hb.last_tick_at, v_start, round(extract(epoch FROM v_start - v_hb.last_tick_at))::integer);
    END IF;
    UPDATE public.db_stall_heartbeat SET last_run_started_at = v_start WHERE id;
  EXCEPTION WHEN OTHERS THEN
    s_errors := s_errors + 1; s_last_error := 'start: ' || SQLERRM;
  END;
  COMMIT;

  LOOP
    v_tick := v_tick + 1;
    v_t0   := clock_timestamp();

    BEGIN
      -- One pass over the in-memory session list. No tables are read.
      SELECT
        count(*) FILTER (WHERE a.backend_type = 'client backend'),
        count(*) FILTER (WHERE a.backend_type = 'client backend' AND a.pid <> v_pid AND a.state = 'active'),
        count(*) FILTER (WHERE a.pid <> v_pid AND a.wait_event_type = 'Lock'),
        count(*) FILTER (WHERE a.backend_type = 'client backend' AND a.state LIKE 'idle in transaction%'),
        coalesce(max(extract(epoch FROM v_t0 - a.query_start))
                 FILTER (WHERE a.backend_type = 'client backend' AND a.pid <> v_pid AND a.state = 'active'), 0),
        coalesce(max(extract(epoch FROM v_t0 - a.state_change))
                 FILTER (WHERE a.backend_type = 'client backend' AND a.state LIKE 'idle in transaction%'), 0)
      INTO v_conn, v_active, v_lockw, v_idle_tx, v_stmt_secs, v_idle_tx_secs
      FROM pg_catalog.pg_stat_activity a;

      v_read_ms := round(extract(epoch FROM clock_timestamp() - v_t0) * 1000)::integer;

      v_reasons := ARRAY[]::text[];
      IF v_late_ms   > c_late_ms     THEN v_reasons := array_append(v_reasons, 'late_tick');      END IF;
      IF v_commit_ms > c_late_ms     THEN v_reasons := array_append(v_reasons, 'slow_commit');    END IF;
      IF v_read_ms   > c_late_ms     THEN v_reasons := array_append(v_reasons, 'slow_reading');   END IF;
      IF v_stmt_secs > c_stmt_secs   THEN v_reasons := array_append(v_reasons, 'long_statement'); END IF;
      IF v_lockw     > 0             THEN v_reasons := array_append(v_reasons, 'lock_wait');      END IF;
      IF v_active   >= c_many_active THEN v_reasons := array_append(v_reasons, 'many_active');    END IF;

      s_max_late    := greatest(s_max_late, v_late_ms);
      s_max_commit  := greatest(s_max_commit, v_commit_ms);
      s_max_read    := greatest(s_max_read, v_read_ms);
      s_max_conn    := greatest(s_max_conn, v_conn);
      s_max_active  := greatest(s_max_active, v_active);
      s_max_lockw   := greatest(s_max_lockw, v_lockw);
      s_max_idle_tx := greatest(s_max_idle_tx, v_idle_tx);
      s_max_stmt    := greatest(s_max_stmt, v_stmt_secs);
      IF v_late_ms > c_late_ms THEN s_late := s_late + 1; END IF;

      IF cardinality(v_reasons) > 0 THEN
        s_notable := s_notable + 1;

        -- Join the episode still in progress, or open a new one.
        v_episode := NULL;
        UPDATE public.db_stall_episodes e
           SET last_seen_at     = v_t0,
               reading_count    = e.reading_count + 1,
               reasons          = ARRAY(SELECT DISTINCT r FROM unnest(e.reasons || v_reasons) r ORDER BY 1),
               max_late_ms      = greatest(e.max_late_ms, v_late_ms),
               max_commit_ms    = greatest(e.max_commit_ms, v_commit_ms),
               max_connections  = greatest(e.max_connections, v_conn),
               max_active       = greatest(e.max_active, v_active),
               max_lock_waiters = greatest(e.max_lock_waiters, v_lockw),
               max_stmt_secs    = greatest(e.max_stmt_secs, v_stmt_secs)
         WHERE e.id = (SELECT x.id FROM public.db_stall_episodes x
                        WHERE x.last_seen_at >= coalesce(v_prev_tick, v_t0) - interval '30 seconds'
                        ORDER BY x.last_seen_at DESC LIMIT 1)
        RETURNING e.id INTO v_episode;

        IF v_episode IS NULL THEN
          INSERT INTO public.db_stall_episodes
            (started_at, last_seen_at, reasons, max_late_ms, max_commit_ms,
             max_connections, max_active, max_lock_waiters, max_stmt_secs)
          VALUES
            -- a late tick means the trouble began back at the previous tick
            (CASE WHEN v_late_ms > c_late_ms OR v_commit_ms > c_late_ms
                  THEN coalesce(v_prev_tick, v_t0) ELSE v_t0 END,
             v_t0, v_reasons, v_late_ms, v_commit_ms, v_conn, v_active, v_lockw, v_stmt_secs)
          RETURNING id INTO v_episode;
        END IF;

        INSERT INTO public.db_stall_readings
          (taken_at, episode_id, tick_no, reasons, late_ms, commit_ms, read_ms,
           connections, active, lock_waiters, idle_in_tx, stmt_secs, idle_tx_secs)
        VALUES
          (v_t0, v_episode, v_tick, v_reasons, v_late_ms, v_commit_ms, v_read_ms,
           v_conn, v_active, v_lockw, v_idle_tx, v_stmt_secs, v_idle_tx_secs)
        RETURNING id INTO v_reading;

        -- Session detail. When the only reason is one long statement, keep
        -- detail for the first two readings of the run, not all twelve.
        IF v_reasons <> ARRAY['long_statement'] OR v_long_only_saved < 2 THEN
          IF v_reasons = ARRAY['long_statement'] THEN
            v_long_only_saved := v_long_only_saved + 1;
          END IF;

          INSERT INTO public.db_stall_activity
            (reading_id, taken_at, episode_id, pid, role_name, application_name, source,
             backend_type, state, wait_event_type, wait_event, stmt_secs, xact_secs,
             query_id, query_norm, blocked_by)
          WITH s AS MATERIALIZED (
            SELECT a.pid, a.usename::text AS role_name, a.application_name, a.backend_type, a.state,
                   a.wait_event_type, a.wait_event, a.query_start, a.state_change, a.xact_start,
                   a.query_id, a.query,
                   CASE WHEN a.wait_event_type = 'Lock' THEN pg_blocking_pids(a.pid) END AS blocked_by
              FROM pg_catalog.pg_stat_activity a
             WHERE a.pid <> v_pid
          )
          SELECT v_reading, v_t0, v_episode, s.pid, s.role_name, s.application_name,
                 public.db_stall_source(s.application_name, s.role_name, s.backend_type),
                 s.backend_type, s.state, s.wait_event_type, s.wait_event,
                 round(extract(epoch FROM v_t0 - coalesce(s.query_start, s.state_change))::numeric, 1),
                 round(extract(epoch FROM v_t0 - s.xact_start)::numeric, 1),
                 s.query_id, public.db_stall_normalize(s.query),
                 CASE WHEN cardinality(s.blocked_by) > 0 THEN s.blocked_by END
            FROM s
           WHERE (s.state IS NOT NULL AND s.state <> 'idle')
              OR s.pid IN (SELECT unnest(b.blocked_by) FROM s b WHERE b.blocked_by IS NOT NULL)
           ORDER BY (s.blocked_by IS NOT NULL) DESC, s.query_start NULLS LAST
           LIMIT c_detail_rows;
        END IF;
      END IF;

      UPDATE public.db_stall_heartbeat SET last_tick_at = v_t0 WHERE id;
    EXCEPTION WHEN OTHERS THEN
      s_errors := s_errors + 1; s_last_error := 'tick ' || v_tick || ': ' || SQLERRM;
    END;

    v_before := clock_timestamp();
    COMMIT;
    v_commit_ms := round(extract(epoch FROM clock_timestamp() - v_before) * 1000)::integer;
    v_prev_tick := v_t0;

    v_remaining := c_run_secs - extract(epoch FROM clock_timestamp() - v_start);
    EXIT WHEN v_remaining < 1;
    v_planned := least(c_tick_secs, v_remaining);
    v_before  := clock_timestamp();
    PERFORM pg_sleep(v_planned);
    -- How much longer than planned the sleep took: the host-freeze signal.
    v_late_ms := greatest(0, round((extract(epoch FROM clock_timestamp() - v_before) - v_planned) * 1000)::integer);
  END LOOP;

  -- Once per run: copy newly failed scheduled jobs (reads by run number only).
  BEGIN
    SELECT last_failed_runid INTO v_mark FROM public.db_stall_heartbeat WHERE id;
    SELECT max(d.runid) INTO v_max FROM cron.job_run_details d;
    IF v_max IS NOT NULL THEN
      INSERT INTO public.db_stall_failed_jobs (runid, jobid, jobname, status, return_message, start_time, end_time)
      SELECT d.runid, d.jobid, j.jobname, d.status, left(d.return_message, 500), d.start_time, d.end_time
        FROM cron.job_run_details d
        LEFT JOIN cron.job j ON j.jobid = d.jobid
       WHERE d.runid > coalesce(v_mark - 2000, v_max - 5000)   -- look back a little for jobs that failed late
         AND d.status = 'failed'
      ON CONFLICT (runid) DO NOTHING;
      UPDATE public.db_stall_heartbeat SET last_failed_runid = v_max WHERE id;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    s_note := concat_ws('; ', s_note, 'failed-job copy: ' || SQLERRM);
  END;

  -- Once per hour: delete everything older than 7 days.
  BEGIN
    IF (SELECT last_cleanup_at IS NULL OR last_cleanup_at < clock_timestamp() - interval '1 hour'
          FROM public.db_stall_heartbeat WHERE id) THEN
      DELETE FROM public.db_stall_readings    WHERE taken_at     < clock_timestamp() - c_keep;  -- activity rows go with them
      DELETE FROM public.db_stall_activity    WHERE taken_at     < clock_timestamp() - c_keep;
      DELETE FROM public.db_stall_episodes    WHERE last_seen_at < clock_timestamp() - c_keep;
      DELETE FROM public.db_stall_minutes     WHERE minute_start < clock_timestamp() - c_keep;
      DELETE FROM public.db_stall_gaps        WHERE gap_end      < clock_timestamp() - c_keep;
      DELETE FROM public.db_stall_failed_jobs WHERE copied_at    < clock_timestamp() - c_keep;
      UPDATE public.db_stall_heartbeat SET last_cleanup_at = clock_timestamp() WHERE id;
      s_note := concat_ws('; ', s_note, 'cleanup ran');
    END IF;
  EXCEPTION WHEN OTHERS THEN
    s_note := concat_ws('; ', s_note, 'cleanup: ' || SQLERRM);
  END;

  -- One summary row for this minute.
  BEGIN
    INSERT INTO public.db_stall_minutes
      (minute_start, run_started_at, run_ended_at, ticks, notable_ticks, late_ticks,
       max_late_ms, max_commit_ms, max_read_ms, max_connections, max_active,
       max_lock_waiters, max_idle_in_tx, max_stmt_secs, reading_errors, last_error, housekeeping_note)
    VALUES
      (date_trunc('minute', v_start), v_start, clock_timestamp(), v_tick, s_notable, s_late,
       s_max_late, s_max_commit, s_max_read, s_max_conn, s_max_active,
       s_max_lockw, s_max_idle_tx, s_max_stmt, s_errors, left(s_last_error, 300), left(s_note, 300));
    UPDATE public.db_stall_heartbeat SET last_run_ended_at = clock_timestamp() WHERE id;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  COMMIT;

  PERFORM pg_advisory_unlock(c_lock_key);
END
$proc$;

-- ---------------------------------------------------------------------
-- 4. Daily digest (reads recorder tables only; sends nothing)
--      SELECT jsonb_pretty(public.db_stall_digest());      -- last 24 hours
--      SELECT jsonb_pretty(public.db_stall_digest(6));     -- last 6 hours (max 168)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.db_stall_digest(_hours integer DEFAULT 24)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  WITH w AS (
    SELECT clock_timestamp() - make_interval(hours => least(greatest(coalesce(_hours, 24), 1), 168)) AS since,
           clock_timestamp() AS until
  ),
  ep AS (
    SELECT e.* FROM public.db_stall_episodes e, w WHERE e.last_seen_at >= w.since
  ),
  act AS (
    SELECT a.* FROM public.db_stall_activity a, w WHERE a.taken_at >= w.since
  ),
  running AS (   -- per stall: what was running, most-seen first
    SELECT x.episode_id,
           jsonb_agg(jsonb_build_object('source', x.source, 'role', x.role_name, 'application', x.application_name,
                                       'query', x.query_norm, 'readings_seen', x.n, 'longest_seconds', x.secs)
                    ORDER BY x.n DESC, x.secs DESC NULLS LAST) AS items
      FROM (
        SELECT a.episode_id, a.source, a.role_name, a.application_name, a.query_norm,
               count(DISTINCT a.reading_id) AS n, max(a.stmt_secs) AS secs,
               row_number() OVER (PARTITION BY a.episode_id
                                  ORDER BY count(DISTINCT a.reading_id) DESC, max(a.stmt_secs) DESC NULLS LAST) AS rn
          FROM act a
         WHERE a.episode_id IS NOT NULL
         GROUP BY 1, 2, 3, 4, 5
      ) x
     WHERE x.rn <= 8
     GROUP BY x.episode_id
  )
  SELECT jsonb_build_object(
    'window', (SELECT jsonb_build_object('from_pacific', public.db_stall_pt(w.since),
                                         'to_pacific', public.db_stall_pt(w.until)) FROM w),

    'recorder', (SELECT jsonb_build_object(
                    'minutes_recorded', count(*),
                    'reading_errors', coalesce(sum(m.reading_errors), 0),
                    'peak_connections', max(m.max_connections),
                    'peak_active', max(m.max_active),
                    'last_tick_pacific', (SELECT public.db_stall_pt(h.last_tick_at) FROM public.db_stall_heartbeat h))
                   FROM public.db_stall_minutes m, w WHERE m.minute_start >= w.since),

    'stall_count',  (SELECT count(*) FROM ep),
    -- stalls where the recorder itself was held up (late tick, slow commit or slow reading)
    'freeze_count', (SELECT count(*) FROM ep WHERE ep.reasons && ARRAY['late_tick', 'slow_commit', 'slow_reading']),

    'stalls', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'start_pacific', public.db_stall_pt(ep.started_at),
               'duration_seconds', greatest(round(extract(epoch FROM ep.last_seen_at - ep.started_at))::integer,
                                            ep.max_late_ms / 1000),
               'reasons', ep.reasons,
               'readings', ep.reading_count,
               'longest_late_tick_ms', ep.max_late_ms,
               'longest_commit_ms', ep.max_commit_ms,
               'peak_connections', ep.max_connections,
               'peak_active', ep.max_active,
               'peak_lock_waiters', ep.max_lock_waiters,
               'longest_statement_seconds', ep.max_stmt_secs,
               'what_was_running', coalesce(r.items, '[]'::jsonb))
             ORDER BY ep.started_at)
        FROM ep LEFT JOIN running r ON r.episode_id = ep.id), '[]'::jsonb),

    'blocking_pairs', coalesce((
      SELECT jsonb_agg(to_jsonb(p) ORDER BY p.readings_seen DESC, p.longest_wait_seconds DESC NULLS LAST)
        FROM (
          SELECT a.source AS blocked_source, a.role_name AS blocked_role, a.query_norm AS blocked_query,
                 coalesce(b.source, 'not captured') AS blocker_source, b.role_name AS blocker_role,
                 b.state AS blocker_state, b.query_norm AS blocker_query,
                 count(DISTINCT a.reading_id) AS readings_seen,
                 max(a.stmt_secs) AS longest_wait_seconds,
                 public.db_stall_pt(min(a.taken_at)) AS first_seen_pacific,
                 public.db_stall_pt(max(a.taken_at)) AS last_seen_pacific
            FROM act a
           CROSS JOIN LATERAL unnest(a.blocked_by) AS bp(pid)
            LEFT JOIN act b ON b.reading_id = a.reading_id AND b.pid = bp.pid
           WHERE a.blocked_by IS NOT NULL
           GROUP BY 1, 2, 3, 4, 5, 6, 7
           ORDER BY 8 DESC
           LIMIT 25
        ) p), '[]'::jsonb),

    'failed_scheduled_jobs', coalesce((
      SELECT jsonb_agg(to_jsonb(f) ORDER BY f.failures DESC)
        FROM (
          SELECT coalesce(j.jobname, 'job ' || j.jobid) AS job, j.return_message AS message, count(*) AS failures,
                 public.db_stall_pt(min(coalesce(j.end_time, j.start_time, j.copied_at))) AS first_pacific,
                 public.db_stall_pt(max(coalesce(j.end_time, j.start_time, j.copied_at))) AS last_pacific
            FROM public.db_stall_failed_jobs j, w
           WHERE coalesce(j.end_time, j.start_time, j.copied_at) >= w.since
           GROUP BY 1, 2
           ORDER BY 3 DESC
           LIMIT 50
        ) f), '[]'::jsonb),

    -- hand-run queries seen at notable readings (admin SQL channel, psql, dashboard)
    'hand_run_queries', coalesce((
      SELECT jsonb_agg(to_jsonb(h) ORDER BY h.longest_seconds DESC NULLS LAST)
        FROM (
          SELECT a.role_name AS role, a.application_name AS application, a.query_norm AS query,
                 count(DISTINCT a.reading_id) AS readings_seen, max(a.stmt_secs) AS longest_seconds,
                 public.db_stall_pt(min(a.taken_at)) AS first_seen_pacific,
                 public.db_stall_pt(max(a.taken_at)) AS last_seen_pacific
            FROM act a
           WHERE a.source = 'admin_sql'
           GROUP BY 1, 2, 3
           ORDER BY 5 DESC NULLS LAST
           LIMIT 25
        ) h), '[]'::jsonb),

    'recorder_gaps', coalesce((
      SELECT jsonb_agg(jsonb_build_object('stopped_pacific', public.db_stall_pt(g.gap_start),
                                          'resumed_pacific', public.db_stall_pt(g.gap_end),
                                          'seconds', g.gap_seconds) ORDER BY g.gap_start)
        FROM public.db_stall_gaps g, w WHERE g.gap_end >= w.since), '[]'::jsonb),

    'recurring_patterns', coalesce((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.stalls DESC, t.readings_seen DESC)
        FROM (
          SELECT a.source, a.role_name AS role, a.application_name AS application, a.query_norm AS query,
                 count(DISTINCT a.episode_id) AS stalls, count(DISTINCT a.reading_id) AS readings_seen,
                 max(a.stmt_secs) AS longest_seconds
            FROM act a
           GROUP BY 1, 2, 3, 4
           ORDER BY 5 DESC, 6 DESC
           LIMIT 20
        ) t), '[]'::jsonb)
  );
$fn$;

REVOKE ALL ON FUNCTION  public.db_stall_normalize(text)          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION  public.db_stall_source(text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION  public.db_stall_pt(timestamptz)          FROM PUBLIC, anon, authenticated;
REVOKE ALL ON PROCEDURE public.db_stall_recorder_run()           FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION  public.db_stall_digest(integer)          FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.db_stall_digest(integer) TO service_role;

-- ---------------------------------------------------------------------
-- 5. The one scheduled job (new name; no existing job is touched)
-- ---------------------------------------------------------------------
-- >>> SCHEDULE
SELECT cron.schedule('db-stall-recorder', '* * * * *', 'CALL public.db_stall_recorder_run()');
-- <<< SCHEDULE
