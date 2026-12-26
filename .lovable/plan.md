# Capturing the cause of the database stalls

Nothing was changed to produce this. All checks were small, read-only lookups.

## What I found today

The 1:33–1:34 PM stall was still inside my log window (about 10 minutes), so I caught it. The four earlier ones (9:26 AM, 12:22, 12:44, 1:02 PM) were already gone from every log I can reach; only the failed-job history confirms them (6–8 jobs each, "job startup timeout").

Timeline for the 1:33 PM stall, Pacific time:

```text
1:31:02  Hand-run search starts through the admin SQL channel (personal access token, postgres user):
         a text search across every row of 22 tables (sales_cache, the three POS caches,
         theo_chat_messages, email_queue, client_debug_logs, inventory_counts and others)
1:31:27  That search finishes after 24.6 s
1:31:48  First sign-in checks time out (36 s waits)
1:32:26  More sign-in checks and one token refresh time out
1:32:50  The same search is started again (approx., worked back from its cancel time)
1:33:11  7 scheduled jobs fail to start; three store-screen reads fail after 90 s
1:33:27  Live-update service starts timing out against the database, repeatedly, until 1:34:32
1:34:40  A routine platform schema check that normally takes ~3 s finishes after 88 s
1:34:50  The second search is cancelled at the 120 s limit; traffic floods back
         (about 1,180 requests in 20 s, against about 60 per 10 s normally)
```

How to read it: the second search ran for the whole stall, but sign-in timeouts had already started about 25 seconds before it began, and the same search finished in 24.6 s the first time. So it is a strong suspect for making this stall worse, not a proven cause. A 2-core machine at 85–92% memory has little room for a two-minute all-table text search. That search was not mine; Ryan, please check whether it was your session and whether your own query history lines up with the four earlier stall times. Cancelled queries leave no trace in the statement statistics, so I cannot check that from here.

Live readings now: database up, no restart, memory 85%, 57 of 90 connections (54 idle), disk 14%, no exhaustion alerts in 48 hours.

Side note: calls to `kds-stream` are timing out at 160 s every minute or so, before and after the stall. Separate from this, worth a look later.

## This week's review (Dec 21–26)

How far back each source goes from my side:

```text
Backend logs (database, sign-in, API, pooler, functions)   about 10 minutes
Scheduled-job history                                      from Dec 25, 1:09 AM PT
Statement statistics and database counters                 totals since the Dec 21 3:00 PM PT restart, no timestamps
Processor, memory, disk, connections                       live snapshot only, plus 48 hours of exhaustion alerts
Host machine, stored server log files                      not reachable
```

So Dec 21–24 cannot be re-examined from here; for those days I only have what was reported in this conversation at the time.

Confirmed evidence:
- No restart since Dec 21 3:00 PM PT. No exhaustion alerts in the last 48 hours.
- Job history holds 42 "job startup timeout" failures: 41 today in six minutes (9:26 AM, 12:22, 12:44, 1:02, 1:33, 1:34 PM) and one on Dec 25. The jobs that fail are simply whichever were due that minute; the four every-minute jobs failed all six times. No single job stands out.
- No scheduled job that did run took longer than 5.3 seconds this window, so the jobs themselves are not the heavy work.
- Counters since the restart show no sign of lock or disk trouble: 0 deadlocks, no lock waits right now, 3 temporary files (148 MB total), 6 forced checkpoints against 1,419 routine ones, under 1% of transactions rolled back.
- Memory has read 85–92% on every check this week; connections 50–61 of 90, nearly all idle.
- Slowest statements since the restart: the platform schema check (normally about 3 s, once 88 s), an extension listing (once 48 s), the 24.6 s all-table text search, and a 16 s search of checklist photo links. The first two are normally quick, so their long runs are symptoms of a stall, not causes.
- Hosting side: Lovable's status page lists no incident Dec 21–26. The underlying database provider's status page lists two that week, a Dec 21 connection problem and a Dec 22 round of restarts, but both name other regions and neither matches this database (London, no restart on Dec 22).

Patterns:
- All known stalls fall in store hours and none at night, which fits load or hand-run work better than scheduled maintenance.
- Stall minutes are not on the hour or on any fixed interval, and spreading the jobs on Dec 21 did not stop them, so job clustering is not the main cause.
- Each stall is short (one to two minutes) and ends by itself with a flood of queued requests.

Cause:
- Confirmed for one stall only: a two-minute hand-run all-table search was running throughout the 1:33 PM stall.
- Likely but unproven: the machine has too little spare memory and processor for any heavy statement during store hours, so one such query, or a brief slowdown of the shared host, freezes everything else.
- Cannot tell apart from here: heavy query versus shared-host slowdown for the other stalls. That needs either the recorder below or host logs pulled by Lovable staff.

## Answers

**1. Can I read logs and metrics for those times?**
Logs: yes for database, sign-in, API, connection pooler, live updates, storage and function logs, but only about the last 10 minutes. Anything older returns nothing. Metrics: only a live snapshot (memory, disk, connections, restarts, 48-hour alerts). I have no history of processor, memory or disk activity, and nothing from the host machine. Missing access: the stored server log files (reading them is reserved for the platform account) and host-level charts.

**2. Can I turn on query or slow-query logging?**
It is already on. Any statement over 10 seconds is logged with its plan, and lock waits over 1 second are logged. That is how the search above showed up. I cannot change server-wide settings. The platform does list the slow-query threshold, plan logging, lock-wait logging and I/O timing as settings the project's own database role may set per role, which a migration could do; I have not tried it. The catch is where the logs are viewed: the backend log search, which only goes back about 10 minutes from here. More logging without longer retention adds little, so I would not change it yet.

**3. Can a lightweight recorder be built, and what if the database is too stalled to run it?**
Yes, by migration only. A once-a-minute job that has to start fresh would fail exactly when needed, the same way the other jobs do. The design below avoids that by keeping the recorder already running: it starts each minute, then stays awake and takes a reading every 5 seconds. When a stall hits, it is mid-loop, and how late it wakes up measures the freeze directly. It also shows what was running just before and just after. An outside monitor is not required for that. It is only needed to see the stall from a phone's point of view (sign-in and API response times), which is the optional second step.

**4. Overhead, retention, and what Jordan sees afterward**
Overhead: one permanently held connection (1 of 90), one small read of the activity list every 5 seconds, and a saved row only when something is notable plus one summary row per minute. No table scans. Each reading has a 2-second limit so the recorder can never pile up.
Retention: 14 days of minute rows, 90 days of stall episodes and failed-job summaries, trimmed nightly.
Afterward, for any stall: when it started and how long the freeze lasted; how many connections were busy, waiting or blocked; the longest-running statement with who ran it and from where; who was blocking whom; which scheduled jobs failed; and whether a hand-run query was in flight.

**5. What I cannot do**
Read logs older than about 10 minutes or the stored server log files; see host processor, disk or "noisy neighbour" data; change server-wide settings; add a standby or move the region. Those need Lovable staff (host logs for Dec 8–26) or a hosting change. Resizing is possible but you asked me not to, and today's evidence does not yet prove it is needed.

## Proposed work (after Jordan approves)

Step 0, no build: until the recorder is in, avoid whole-table text searches through the admin SQL channel during store hours, or run them with a 10-second limit.

Step 1, one migration (the recorder):
1. A private table for readings and one for stall episodes, locked to the backend only.
2. A recorder routine started by one scheduled job each minute (1,440 starts a day). It loops for about 58 seconds, reading every 5 seconds. This runs around the clock; the database is already kept awake by the existing 42 jobs, so it adds no new idle cost, only the one connection.
3. A nightly copy of failed scheduled jobs into a kept table before the 24-hour cleanup removes them.
4. A super-admin-only report function returning episodes and readings for a time range, for Ryan's screen or for me to read on request.
5. Nightly trim to the retention above.

Step 2, optional, only if Step 1 leaves questions: a small backend function that times a trivial sign-in-free database call every 10 seconds during store hours and saves the results once the database answers again. I have not priced its running cost.

Check after Step 1: confirm rows arrive every minute, confirm a deliberately slow harmless statement (a 12-second sleep) appears in the readings, and confirm the report function refuses non-super-admins.

## Technical details

- Recorder is a `plpgsql` procedure with `COMMIT` and `pg_stat_clear_snapshot()` between `pg_sleep(5)` ticks; tick lateness = `clock_timestamp()` minus expected wake time. `SET statement_timeout = '2s'` per reading, whole loop capped under 60 s.
- Each reading: counts by `state` and `wait_event_type` from `pg_stat_activity`, top 5 by `now() - query_start` (role, `application_name`, age, first 300 characters of text), `pg_blocking_pids()` pairs only when any backend waits on a lock, and deltas from `pg_stat_database` (rollbacks, temp bytes, blocks read). The `postgres` role holds `pg_read_all_stats` (verified), so other roles' statements are visible.
- Detailed rows saved only when: tick late by over 2 s, any statement over 5 s, any lock wait, or over 15 active backends. Otherwise one aggregate row per minute.
- Tables in `public` with RLS on, no policies, grants to `service_role` only; report via `SECURITY DEFINER` function gated on super admin, `EXECUTE` revoked from `anon`. API statements are parameterised, so typed values (including PINs) do not appear in the captured text; hand-run SQL text is captured as written, which is why access is super-admin only.
- No change to punch clock, PIN, tablet, `sales_cache`, `labor_cache`, existing job commands or schedules. No resize. One new scheduled job; I will pick an unused name and confirm `cron.max_running_jobs` has room before applying.
- Current settings read: `auto_explain.log_min_duration = 10000`, `log_lock_waits = on`, `deadlock_timeout = 1000`, `log_min_duration_statement = -1`, `track_io_timing = off`, `max_connections = 90`.

## Optional ideas

- Lower plan logging to 3 s for the API role once the recorder exists, so its readings can be matched to plans while I am watching.
- A 30-second statement limit on the admin SQL role, so no hand-run query can run two minutes again.
