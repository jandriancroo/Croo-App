# Dec 8 outage: evidence review (investigation only)

## What the evidence shows (read-only checks, this turn)

All times PT unless marked UTC.

Log access: the backend log store now only holds lines from 11:53 AM PT onward, for every source (Postgres, auth, PostgREST, pooler, edge). Query result: earliest postgres_logs 19:55 UTC, auth_logs 19:54 UTC, pgbouncer_logs 19:57 UTC. The 10:25–11:30 lines (and the 11:15–11:28 lines quoted this morning) are no longer readable to me. There is no separate Supavisor source; the pooler appears only as pgbouncer_logs.

Metrics: the health tool returns current values only. There is no CPU, memory, swap, IO-wait or disk-burst history from 8:00–11:30 available to me.

Cron (cron.job_run_details, still readable), all "job startup timeout":
- 9:14 — 9 runs, up to 20 s
- 9:30 — 20 runs, up to 30 s
- 9:38 — 9 runs, up to 11 s
- 10:04 — 9 runs, up to 34 s
- 10:32 — 9 runs, up to 528 s, then zero runs 10:33–10:39
- 10:40–11:24: every minute ran normally, zero failures (Postgres up while login failed)
- No failures 8:00–9:13

Settings now: cron.use_background_workers = off (each cron job opens its own database connection), max_connections 90, 57 connections open at a quiet moment, 41 active jobs, 7 run every minute, Postgres started 11:27:02.

Code timeline (git): 0132 committed 9:17, 0133 9:32, 0134 9:48, Location Access 4a08ab4de 10:12.

## Answers

1. Actual error lines 10:25–11:30: not readable — the log store has rotated past that window. Only Lovable can pull them.
2. Warnings before 9:10: no history accessible to me. Indirect signal: connections sit at 57 of 90 even when quiet.
3. "Job startup timeout" means cron could not open a database connection in time. Failures started at 9:14, before 0132 (9:17), and recur at 10:04 and 10:32 with no migration. The 9:30 spike matches 0133 but is also the busiest cron minute (20 jobs). Migrations were small permission/function changes. Evidence points to connection-starved startup, not the migrations; not proven.
4. 4a08ab4de is a frontend-only Location Access change (one extra column, one lookup). Failures began an hour earlier, so it did not start this. I did not publish it; I can't confirm who did — the publish history in project settings shows that.
5. The restart cleared the symptoms. Cause not removed.

## Proposed next steps (need build mode / approval)

1. Ask Lovable to pull retained platform logs and metrics for 9:00–11:30 PT (auth→database timeout, pooler, CPU/IO).
2. Set up our own evidence capture: a scheduled snapshot of connection count by user/app and cron failures into a table, so the next incident leaves evidence.
3. Reduce connection pressure: spread jobs off :00/:30, review the 7 every-minute jobs, find which app holds most of the 57 connections.
4. Alert Jordan when cron startup timeouts appear (earliest warning today, ~2 h before login broke).
5. Update the postmortem with this timeline and the log-retention gap.
