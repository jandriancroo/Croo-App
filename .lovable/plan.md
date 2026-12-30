# Plan: two separate items

Plan only. Nothing was changed; every check was a small read-only lookup. The two parts are independent and can be shipped one without the other.

# Part 1 (Ryan): naming the slow tasks, monitor-only recorder add-on

## Correction to what I said earlier

The recorder already saves the names of most slow tasks (in `db_stall_activity`). I looked in the wrong place before. For the last 2 days:

| Slow task (5 s or more) | Times seen | Worst | Usual |
|---|---:|---:|---:|
| Employee write-ups list (app) | 31 | 7.8 s | 0.05 s |
| Live-updates change reader | 3 | 7.1 s | 0.01 s |
| Checklist completion lookup (before 0158) | 3 | 7.4 s | 0.53 s |
| Schedule warning flags | 2 | 6.6 s | 0.42 s |
| A few one-off hand-run checks | 1 each | | |

The write-ups list is the repeating one, last seen Dec 30 02:26 UTC, and it is alone each time (1 active, 0 lock waiters).

So this change is an improvement, not a missing piece. What it fixes in today's recorder:

- Detail is skipped after the first two slow readings in a minute: 7 of 50 slow readings in 2 days have no name.
- Text is cut to 300 characters and comes only from the live session, never from `pg_stat_statements`.
- One row per sample, plus 66 noise rows from the live-updates replication line.
- 7-day retention.

## What the migration does

- New private table `db_stall_slow_queries`: one row per slow statement (keyed by pid + start time), updated on each later sample with the longest duration seen.
- Two triggers on recorder tables call it. `db_stall_recorder_run`, the cron job, its schedule, `/system`, `get_system_overview` and `db_stall_digest` are not edited.
- Fires only when the recorder itself saves a reading with `long_statement`, so normal ticks cost nothing extra.
- `pg_stat_statements` is read only when a new slow statement appears (measured 22 ms, capped at 10 rows).
- Every stored text, including the `pg_stat_statements` text, goes through one masker that fails closed.
- Rows older than 14 days are deleted when the recorder's hourly cleanup runs.

## Things to know before saying ship

- The recorder flags a statement at more than 5.0 s, not 5.0 s or more. Keeping its rule avoids editing the recorder.
- It samples every 5 s, so a 5–10 s statement can be missed; 10 s or more is always seen.
- "Waiting" means active and waiting on Lock, LWLock, BufferPin, IO or IPC. Lock waits are also counted on their own. `recorder_late_ms` is the whole-database-pause signal.
- The masker cuts text at the first comment, dollar quote, backslash or unpaired quote and adds `[cut]`. It over-cuts on purpose.
- `service_role` gets SELECT only, as 0153 intended. The platform adds its own sandbox role to new tables; the migration cannot name it.
- Capture errors are swallowed silently. A slow reading with no matching row is the sign.
- The existing `db_stall_normalize` (used for `db_stall_activity.query_norm`) does not handle unclosed literals, dollar quotes, comments or `E''` strings. Out of scope here; say if you want it fixed separately.
- Not run: the masker and the capture read were tested read-only on live; the table, triggers and insert were not.

## Technical details

Next number: `0177_slow_task_names`.

### Migration SQL

```sql
-- RC-216b  Slow task names for the stall recorder (monitor only)
-- Undo: SHARED_WORKSPACE/undo/slow_task_names.down.sql
SET LOCAL lock_timeout = '3s';

CREATE TABLE public.db_stall_slow_queries (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  first_seen_at       timestamptz NOT NULL,
  last_seen_at        timestamptz NOT NULL,
  samples             integer NOT NULL DEFAULT 1,
  pid                 integer NOT NULL,
  query_start         timestamptz NOT NULL,
  query_id            bigint,
  query_text          text,          -- masked only, never raw
  text_source         text NOT NULL DEFAULT 'none',  -- pg_stat_statements | activity_masked | none
  duration_secs       numeric(10,1) NOT NULL,        -- longest seen
  state               text,
  wait_event_type     text,
  wait_event          text,
  application_name    text,
  usename             text,
  others_active       integer NOT NULL DEFAULT 0,    -- peak across samples
  others_waiting      integer NOT NULL DEFAULT 0,
  others_lock_waiting integer NOT NULL DEFAULT 0,
  recorder_late_ms    integer NOT NULL DEFAULT 0,
  UNIQUE (pid, query_start)
);
CREATE INDEX db_stall_slow_queries_first_seen_idx ON public.db_stall_slow_queries (first_seen_at);
CREATE INDEX db_stall_slow_queries_last_seen_idx  ON public.db_stall_slow_queries (last_seen_at);

REVOKE ALL ON public.db_stall_slow_queries FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.db_stall_slow_queries_id_seq FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.db_stall_slow_queries TO service_role;
ALTER TABLE public.db_stall_slow_queries ENABLE ROW LEVEL SECURITY;
-- No policies on purpose.

-- Masker. Fails closed: anything it cannot pair safely is cut off.
CREATE FUNCTION public.db_stall_mask(_q text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
  SELECT nullif(btrim(regexp_replace(regexp_replace(
           replace(CASE WHEN e.p > 0 THEN left(d.t, e.p - 1) ELSE d.t END, chr(1), '''?'''),
           '\m\d\w*\M', '?', 'g'), '\s+', ' ', 'g'))
         || CASE WHEN b.p > 0 OR c.cut OR e.p > 0 THEN ' [cut]' ELSE '' END, '')
  FROM (SELECT replace(left(_q, 1000), chr(1), '') AS t) a
  -- cut at the first comment, backslash or dollar quote
  CROSS JOIN LATERAL (SELECT regexp_instr(a.t, '--|/\*|\\|\$([A-Za-z_][A-Za-z_0-9]*)?\$') AS p) b
  CROSS JOIN LATERAL (SELECT CASE WHEN b.p > 0 THEN left(a.t, b.p - 1) ELSE a.t END AS t) b2
  -- double quotes that do not pair cleanly: cut at the first apostrophe
  CROSS JOIN LATERAL (SELECT position('"' in regexp_replace(b2.t, '"[^"'']*"', '', 'g')) > 0
                             AND position('''' in b2.t) > 0 AS cut) c
  CROSS JOIN LATERAL (SELECT CASE WHEN c.cut THEN left(b2.t, position('''' in b2.t) - 1) ELSE b2.t END AS t) c2
  -- the required literal and number masking
  CROSS JOIN LATERAL (SELECT replace(
      regexp_replace(regexp_replace(left(c2.t, 1000), '''(?:[^'']|'''')*''', '''?''', 'g'), '\m\d+\M', '?', 'g'),
      '''?''', chr(1)) AS t) d
  -- any apostrophe left is an unclosed or truncated literal: cut there
  CROSS JOIN LATERAL (SELECT position('''' in d.t) AS p) e;
$fn$;

CREATE FUNCTION public.db_stall_capture_slow(_taken_at timestamptz, _late_ms integer)
RETURNS integer LANGUAGE plpgsql SET search_path = '' AS $fn$
DECLARE
  c_min_secs constant numeric := 5;
  c_max_rows constant integer := 10;
  v_pid integer := pg_backend_pid();
  v_n   integer := 0;
  v_ids bigint[];
BEGIN
  INSERT INTO public.db_stall_slow_queries AS q
    (first_seen_at, last_seen_at, pid, query_start, query_id, query_text, text_source, duration_secs,
     state, wait_event_type, wait_event, application_name, usename,
     others_active, others_waiting, others_lock_waiting, recorder_late_ms)
  WITH act AS MATERIALIZED (
    SELECT a.pid, a.usename::text AS usename, a.application_name, a.state, a.wait_event_type,
           a.wait_event, a.query_start, a.query_id, public.db_stall_mask(a.query) AS txt
      FROM pg_catalog.pg_stat_activity a
     WHERE a.backend_type = 'client backend' AND a.pid <> v_pid AND a.state = 'active'
  ),
  tot AS (
    SELECT count(*)::integer AS n_active,
           (count(*) FILTER (WHERE wait_event_type IN ('Lock','LWLock','BufferPin','IO','IPC')))::integer AS n_wait,
           (count(*) FILTER (WHERE wait_event_type = 'Lock'))::integer AS n_lock
      FROM act
  )
  SELECT _taken_at, _taken_at, s.pid, s.query_start, s.query_id, s.txt,
         CASE WHEN s.txt IS NULL THEN 'none' ELSE 'activity_masked' END,
         round(extract(epoch FROM _taken_at - s.query_start)::numeric, 1),
         s.state, s.wait_event_type, s.wait_event, left(s.application_name, 100), s.usename,
         tot.n_active - 1,
         tot.n_wait - ((s.wait_event_type IN ('Lock','LWLock','BufferPin','IO','IPC')) IS TRUE)::integer,
         tot.n_lock - ((s.wait_event_type = 'Lock') IS TRUE)::integer,
         greatest(coalesce(_late_ms, 0), 0)
    FROM act s CROSS JOIN tot
   WHERE s.query_start <= _taken_at - make_interval(secs => c_min_secs)
   ORDER BY s.query_start
   LIMIT c_max_rows
  ON CONFLICT (pid, query_start) DO UPDATE
     SET last_seen_at        = EXCLUDED.last_seen_at,
         samples             = q.samples + 1,
         duration_secs       = greatest(q.duration_secs, EXCLUDED.duration_secs),
         state               = EXCLUDED.state,
         wait_event_type     = CASE WHEN EXCLUDED.wait_event_type IS NOT NULL
                                    THEN EXCLUDED.wait_event_type ELSE q.wait_event_type END,
         wait_event          = CASE WHEN EXCLUDED.wait_event_type IS NOT NULL
                                    THEN EXCLUDED.wait_event ELSE q.wait_event END,
         others_active       = greatest(q.others_active, EXCLUDED.others_active),
         others_waiting      = greatest(q.others_waiting, EXCLUDED.others_waiting),
         others_lock_waiting = greatest(q.others_lock_waiting, EXCLUDED.others_lock_waiting),
         recorder_late_ms    = greatest(q.recorder_late_ms, EXCLUDED.recorder_late_ms);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RETURN 0; END IF;

  -- Preferred text: pg_stat_statements, only for statements first seen now.
  BEGIN
    SELECT array_agg(DISTINCT n.query_id) INTO v_ids
      FROM public.db_stall_slow_queries n
     WHERE n.first_seen_at = _taken_at AND n.query_id IS NOT NULL;
    IF v_ids IS NOT NULL THEN
      UPDATE public.db_stall_slow_queries n
         SET query_text = m.txt, text_source = 'pg_stat_statements'
        FROM (SELECT DISTINCT ON (s.queryid) s.queryid, public.db_stall_mask(s.query) AS txt
                FROM extensions.pg_stat_statements s
               WHERE s.queryid = ANY (v_ids)
               ORDER BY s.queryid, s.calls DESC
               LIMIT c_max_rows) m
       WHERE n.first_seen_at = _taken_at AND n.query_id = m.queryid AND m.txt IS NOT NULL;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;  -- keep the masked fallback
  END;
  RETURN v_n;
END
$fn$;

CREATE FUNCTION public.db_stall_slow_capture_trg()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $fn$
BEGIN
  BEGIN
    PERFORM public.db_stall_capture_slow(NEW.taken_at, NEW.late_ms);
  EXCEPTION WHEN OTHERS THEN
    NULL;  -- never undo the recorder's own reading
  END;
  RETURN NULL;
END
$fn$;

CREATE FUNCTION public.db_stall_slow_cleanup_trg()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $fn$
BEGIN
  BEGIN
    DELETE FROM public.db_stall_slow_queries
     WHERE last_seen_at < clock_timestamp() - interval '14 days';
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NULL;
END
$fn$;

REVOKE ALL ON FUNCTION public.db_stall_mask(text),
                       public.db_stall_capture_slow(timestamptz, integer),
                       public.db_stall_slow_capture_trg(),
                       public.db_stall_slow_cleanup_trg()
  FROM PUBLIC, anon, authenticated, service_role;

-- Self-test: abort the whole migration if the masker leaks or the capture cannot run.
DO $chk$
DECLARE s text; r text;
BEGIN
  FOREACH s IN ARRAY ARRAY[
    'select * from t where n = ''secret'' and id = 12345',
    'select * from t where n = ''it''''s secret'' and x = ''secr',
    'select $$secret$$, $tag$secret$tag$',
    'select 1 -- don''t' || chr(10) || ' where x = ''secret''',
    'select /* it''s */ ''secret'', ''a''',
    'select E''it' || chr(92) || '''s secret'', ''b''',
    'select "o''brien" from t where a = ''secret'' and b = ''secret''',
    'select ''a -- b'', ''secret''',
    'select ''{"a":"secret"}''::jsonb, "public"."tab',
    'select 0xDEAD12345, 1e12345, 12345.12345'
  ] LOOP
    r := public.db_stall_mask(s);
    IF r ~ 'secret|12345' THEN
      RAISE EXCEPTION 'db_stall_mask self-test failed: %', left(r, 80);
    END IF;
  END LOOP;
  PERFORM public.db_stall_capture_slow(clock_timestamp(), 0);
END
$chk$;

-- Hooks last, so nothing fires unless everything above succeeded.
CREATE TRIGGER db_stall_slow_capture
  AFTER INSERT ON public.db_stall_readings
  FOR EACH ROW WHEN ('long_statement' = ANY (NEW.reasons))
  EXECUTE FUNCTION public.db_stall_slow_capture_trg();

CREATE TRIGGER db_stall_slow_cleanup
  AFTER UPDATE OF last_cleanup_at ON public.db_stall_heartbeat
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.db_stall_slow_cleanup_trg();
```

### Rollback SQL (for SHARED_WORKSPACE/undo/slow_task_names.down.sql; not written by me)

```sql
BEGIN;
SET LOCAL lock_timeout = '3s';
DROP TRIGGER IF EXISTS db_stall_slow_capture ON public.db_stall_readings;
DROP TRIGGER IF EXISTS db_stall_slow_cleanup ON public.db_stall_heartbeat;
DROP FUNCTION IF EXISTS public.db_stall_slow_capture_trg();
DROP FUNCTION IF EXISTS public.db_stall_slow_cleanup_trg();
DROP FUNCTION IF EXISTS public.db_stall_capture_slow(timestamptz, integer);
DROP FUNCTION IF EXISTS public.db_stall_mask(text);
DROP TABLE IF EXISTS public.db_stall_slow_queries;
COMMIT;
```

The rollback leaves the recorder, its tables and its job exactly as they are now, because the migration never edits them.

### After ship, I would confirm

- Table has RLS on, zero policies, and no anon or authenticated privileges.
- Both triggers exist; `db_stall_recorder_run` source hash is unchanged (`ee6f8f48…`).
- The recorder's next minutes show `reading_errors = 0`.

# Part 2 (Jordan): chat button as a tab on the right edge

Today the Chats screen has a small orange circle next to the title that opens direct messages.

What changes, on the Chats screen only:

- The circle becomes a tab that comes out of the right edge of the screen: flat against the edge, rounded on the left side only.
- Larger than today: about 64 wide by 52 tall (the circle is 40 by 40).
- Icon inspired by your reference: a speech bubble with three dots, with a second bubble outline behind it. Drawn in the app's own colors (orange tab, light icon), not the blue of the sample.
- It sits at the same height as the "Chats" title and scrolls with the page, like the circle does now.
- The red unread number stays, moved to the tab's top-left corner so the screen edge does not clip it.
- Tapping it opens the same direct-messages panel. Nothing about messages, unread counts or alerts changes.

Not touched: the folding-phone (Duo) layout, which hides this button already; the bottom dock; the support button.

Technical details:

- `src/pages/Messages.tsx`: replace the `action` button's shape and icon; keep `aria-label="Open direct messages"` (Duo CSS hides the button by that label), `onClick`, and the badge logic.
- Icon as a small inline SVG component in `src/components/messages/`, using `currentColor` and semantic tokens (`bg-accent`, `text-accent-foreground`).
- Tab reaches the screen edge with a negative right margin equal to the page padding, `rounded-l-full rounded-r-none`; checked at phone and desktop widths, since the page is capped at 640 wide on desktop and the tab should then sit at the column edge.

Open choice: if you would rather the tab stay pinned to the screen edge while you scroll the feed, say so and I will plan it that way instead.
