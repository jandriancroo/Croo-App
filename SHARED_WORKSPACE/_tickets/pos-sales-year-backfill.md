<!--
SHARED WORKSPACE — cross-session reference for Jordan + Lovable + Claude.
Convention: dated + attributed entries, STATUS on each item, newest at top, never delete.
-->

# POS sales year load (auto 366-day backfill + POS card progress)

## [2026-12-04 · Author: Lovable] STATUS: DONE (not published) — tips skip + post-backfill rebuild
- Historical tips are no longer loaded: the year load sends skipTips to clover-sync sync_dates (the only historical path that wrote daily_tips). QuBeyond sync-dates and Aloha sync_dates never wrote tips; the flag is passed and ignored there. Today/yesterday/live syncs and the payroll sync-tips path are unchanged.
- When the 366 days finish, the processor queues one resumable `rebuild_derived_sales` task (cursor: location_integrations.rebuild_stage). Same 3-try backoff and the existing every-minute sweeper (~15 min stall). The year shows Done only after the rebuild finishes.
- Stage hooked up: **Goals** — goal-engine run_location with writePlanning: true (shared goal engine: Planning for the coming week, NULL-only so locked weeks stay; Living through month-end; Manager Overrides untouched; pace recomputed inside the same run).
- Inventoried and skipped: projections/pace (already inside the goal engine run; sales-week-projections is only an ensureLivingWeek wrapper); SDLY/SWLY/SDLW (read live from sales_cache, no stored cache; Toast SDLY seed is Toast-only); hourly/daypart (stored by the POS sync itself); gross (_sales_gross_rebuild trigger on upsert); theo_day_insights (AI, built on demand per viewed day); croo_ai_briefings (AI, today only); dow_sales_profile / item usage rates (locked inventory system); Smart Close labor_shift_outcomes / labor_close_habits / labor_pace_scorecard (read punches + sales, own nightly learning path, last 3/14 days); labor-intelligence (AI, reads punches, yesterday only); Google reviews (from Google, not sales); hourly/day-part pulses (live notifications); tips (never).
- POS card: Sales X of 366 › Goals (→ "Goals ready") › Done. Re-run after a finished year runs the rebuild again; Re-run after a failed rebuild resumes only the rebuild.
- Nothing was queued for any store by the migration. Sewell will be rebuilt by Jordan after publish.

## [2026-12-04 · Author: Lovable] STATUS: DONE (not published)
- Connecting QuBeyond, Clover or Aloha (new, or switched back on) queues a 366-day sales load automatically. Toast, PFG, Produce Alliance, Ovation are never queued.
- Queue processor loads 7 days per batch, saves progress + a resume cursor on the store's POS connection, and retries with 2/4-minute backoff (max 3). After the cap the card says "Needs attention" in plain words and auto-queueing stops until Re-run.
- The existing every-minute queue run now sweeps stuck jobs (~15 min) and requeues stalled loads from the cursor. No new cron.
- POS cards: Sync Today / Sync Yesterday / Sync Sales / Sync yesterday buttons replaced by "X of 366 days loaded" + state + Re-run (manager+, store access). Toast shows days found in sales history and a note that the robot loads it.
- Signed-in users can no longer write the job list directly. Nothing was queued for already-connected stores or Mullica Hill.
- Test plan: Jordan connects Clover at Mullica Hill and watches the Clover card.
