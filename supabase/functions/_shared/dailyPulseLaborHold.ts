// Daily Pulse (daily_summary) hold until the night's labor backfill is done.
//
// Why: queue_nightly_emails (3:05 AM PT) queues daily_summary jobs, queue_nightly_maintenance
// (3:12 AM PT) queues one backfill_labor task per active store, and email-batch-sender
// (13,28,43,58 past the hour) builds the pulses. The 3:13 run can build a store's pulse
// before that store's backfill_labor has written yesterday's labor_cache row, so the
// Labor column shows 0. This helper decides whether daily_summary jobs should wait.
//
// Rules:
// - Only daily_summary jobs wait. Other email types are never held.
// - Wait only inside the nightly window [3:05, 3:43) AM Pacific.
// - Cutoff: from 3:43 AM PT on, pulses send no matter what the backfill did
//   (failed, stuck, or never queued). Pulses can never be held past 3:43 AM PT.
// - Backfill "done" = at least one backfill_labor row exists for yesterday and none of
//   them is pending, processing, or a retryable error (retry_count < 3).
// - If the maintenance_queue lookup fails, hold (until the cutoff).

export const HOLD_WINDOW_START_MIN = 3 * 60 + 5; // 3:05 AM PT
export const HOLD_CUTOFF_MIN = 3 * 60 + 43; // 3:43 AM PT
export const MAX_BACKFILL_RETRIES = 3; // same as maintenance-queue-processor MAX_RETRIES

export interface BackfillTaskRow {
  status: string | null;
  retry_count: number | null;
}

/** Minutes since midnight in America/Los_Angeles, plus yesterday's PT date (YYYY-MM-DD). */
export function pacificClock(now: Date): { minutes: number; yesterday: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "0";
  const minutes = Number(get("hour")) * 60 + Number(get("minute"));
  const todayUtcNoon = Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day")), 12);
  const yesterday = new Date(todayUtcNoon - 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return { minutes, yesterday };
}

export function inHoldWindow(now: Date): boolean {
  const { minutes } = pacificClock(now);
  return minutes >= HOLD_WINDOW_START_MIN && minutes < HOLD_CUTOFF_MIN;
}

/** True when every backfill_labor row for the night is finished (done or permanently failed). */
export function laborBackfillFinished(rows: BackfillTaskRow[] | null | undefined): boolean {
  if (!rows || rows.length === 0) return false; // not queued yet
  return rows.every((r) => {
    if (r.status === "done") return true;
    if (r.status === "error" && (r.retry_count ?? 0) >= MAX_BACKFILL_RETRIES) return true;
    return false;
  });
}

type QueueClient = {
  from: (table: string) => any;
};

/**
 * Returns true when daily_summary jobs should be left pending on this run.
 * Never throws.
 */
export async function shouldHoldDailyPulse(supabase: QueueClient, now: Date = new Date()): Promise<boolean> {
  try {
    if (!inHoldWindow(now)) return false;
    const { yesterday } = pacificClock(now);
    const { data, error } = await supabase
      .from("maintenance_queue")
      .select("status, retry_count")
      .eq("task_type", "backfill_labor")
      .eq("target_date", yesterday);
    if (error) {
      console.error("[email-batch-sender] labor backfill status lookup failed; holding Daily Pulse until cutoff:", error?.message ?? error);
      return true;
    }
    return !laborBackfillFinished(data as BackfillTaskRow[] | null);
  } catch (err) {
    console.error("[email-batch-sender] labor backfill status check threw; holding Daily Pulse until cutoff:", err);
    return true;
  }
}
