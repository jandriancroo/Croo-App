-- Cron schedule stagger (approved by Jordan 2026-12-21).
-- Spreads the 42 active pg_cron jobs off the top of the minute so they stop
-- colliding (Dec 20 incident: 491 job startup timeouts, 24-28 jobs at :00).
-- Only cron.job.schedule changes. Commands, active flags, job names and the
-- UTC hours of the nightly jobs are untouched. cron.timezone is GMT.
-- Idempotent: re-running sets the same schedules; a missing job is skipped with a NOTICE.
-- Unchanged at '* * * * *': alert-push-sender, shift-reminder-dispatch-every-minute,
-- sync-sales-every-minute, trigger-alarm-tasks-sql.
-- NOT applied to the live DB by this file alone: Lovable must run this migration.

DO $$
DECLARE
  r record;
  v_jobid bigint;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
    ('email-queue-sender-every-minute', '1-59/2 * * * *'), -- every 2 min on odd minutes
    ('shift-overstay-every-minute', '2-59/5 * * * *'), -- every 5 min at :02,:07,...
    ('tablet-sessions-expire', '4-59/5 * * * *'), -- every 5 min at :04,:09,...
    ('process-maintenance-queue', '1-59/3 * * * *'), -- every 3 min at :01,:04,...
    ('aloha-sync-every-2-min', '2-59/3 * * * *'), -- every 3 min at :02,:05,...
    ('clover-sync-every-2-min', '3-59/3 * * * *'), -- every 3 min at :03,:06,...
    ('check-alerts-sql', '1-59/5 * * * *'), -- every 5 min at :01,:06,...
    ('pfg-keep-alive-every-5m', '3-59/5 * * * *'), -- every 5 min at :03,:08,...
    ('theo-keep-warm', '2-59/5 * * * *'), -- every 5 min at :02,:07,...
    ('toast-watchdog', '1-59/5 * * * *'), -- every 5 min at :01,:06,...
    ('check-weekly-checklist-alerts', '8,23,38,53 * * * *'), -- every 15 min
    ('email-batch-sender-every-5min', '13,28,43,58 * * * *'), -- every 15 min
    ('toast-session-check', '3-59/5 12,13 * * *'), -- every 5 min, UTC hours 12+13 only (5 AM PT in PDT and PST); _toast_session_check_due() still gates to 5:15-5:59 AM PT
    ('auto-clock-out', '9,39 * * * *'), -- every 30 min
    ('day-part-pulse-every-15min', '6 * * * *'), -- once hourly at :06 (inside the local_minutes < 15 landing window)
    ('overdue-checklist-digest', '19,49 * * * *'), -- every 30 min
    ('hourly-sales-pulse', '4 * * * *'), -- hourly at :04
    ('auto-punch-out-early', '7 * * * *'), -- hourly at :07
    ('labor-pace-scorecard-6pm', '11 * * * *'), -- hourly at :11
    ('availability-insights-hourly', '14 * * * *'), -- hourly at :14
    ('goal-engine-tick', '28 * * * *'), -- hourly at :28
    ('aloha-sync-yesterday-3am-pst', '2 11 * * *'), -- 3:02 AM PST (UTC hour kept)
    ('clover-sync-yesterday-3am-pst', '6 11 * * *'), -- 3:06 AM PST (UTC hour kept)
    ('qubeyond-sync-yesterday-3am-pst', '8 11 * * *'), -- 3:08 AM PST (UTC hour kept)
    ('queue-nightly-maintenance', '12 11 * * *'), -- 3:12 AM PST, last of the 3 AM group (UTC hour kept)
    ('cleanup-internal-logs', '8 9 * * *'), -- 1:08 AM PST (UTC hour kept)
    ('labor-close-habits-nightly', '8 12 * * *'), -- 4:08 AM PST (UTC hour kept)
    ('generate-daily-briefing-6am', '2 14 * * *') -- 6:02 AM PST (UTC hour kept)
    ) AS t(jobname, schedule)
  LOOP
    SELECT j.jobid INTO v_jobid FROM cron.job j WHERE j.jobname = r.jobname;
    IF v_jobid IS NULL THEN
      RAISE NOTICE 'cron stagger: job % not found, skipped', r.jobname;
    ELSE
      PERFORM cron.alter_job(job_id := v_jobid, schedule := r.schedule);
    END IF;
  END LOOP;
END $$;
