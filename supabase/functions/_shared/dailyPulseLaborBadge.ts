// Daily Pulse (daily_summary) labor box: source badge + empty-labor wording.
// Display only. Never changes which labor_cache rows are summed or any labor math.

export type LaborRow = { source?: string | null; labor_hours?: number | null; labor_cost?: number | null };

export const NO_LABOR_COLLECTED = "No labor data collected";
export const NO_LABOR_PLUGIN = "No labor plugin";

const POS_SOURCES = ["qubeyond", "aloha", "clover", "toast"];

const BADGES: Record<string, string> = {
  punch_clock: "CrooHQ",
  toast: "Synced with Toast",
  aloha: "Synced with Aloha",
  qubeyond: "Synced with Q",
  clover: "Synced with Clover",
};

export function laborSourceBadge(source: string | null | undefined): string | null {
  return source ? BADGES[source] ?? null : null;
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v)) || 0;
const rowHasLabor = (r: LaborRow) => num(r.labor_hours) > 0 || num(r.labor_cost) > 0;

/**
 * Same rule as public.labor_source_for: an active POS integration
 * (qubeyond, aloha, clover, toast) with credentials.pull_labor = 'true' is the
 * labor source (oldest wins if several); otherwise 'punch_clock'.
 */
export function laborSourceFromIntegrations(
  rows: { integration_type: string; is_active?: boolean | null; credentials?: any; created_at?: string | null; id?: string }[] | null | undefined,
): string {
  const hits = (rows || [])
    .filter((r) => r.is_active && POS_SOURCES.includes(r.integration_type) && String(r.credentials?.pull_labor) === "true")
    .sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || String(a.id ?? "").localeCompare(String(b.id ?? "")));
  return hits.length ? hits[0].integration_type : "punch_clock";
}

export interface LaborBoxInput {
  /** That day's labor_cache rows (all sources), the same rows the email sums. */
  rows: LaborRow[] | null | undefined;
  /** public.labor_source_for(location), or the same rule. */
  configuredSource: string | null | undefined;
  /** Store has CrooHQ time tracking (paired punch clock tablet or punch-clock labor history). */
  usesTimeTracking: boolean;
  isClosedDay: boolean;
}

export interface LaborBoxDisplay {
  /** Source named on the badge (closed days included). */
  source: string | null;
  badge: string | null;
  /** Replaces 0.0% / $0 / 0.0h when set; null keeps the normal numbers. */
  emptyMessage: string | null;
}

export function decideLaborBox(input: LaborBoxInput): LaborBoxDisplay {
  const rows = input.rows || [];
  const configured = input.configuredSource || "punch_clock";
  const withLabor = rows.filter(rowHasLabor);

  let source: string | null;
  if (withLabor.length > 0) {
    // Prefer the source actually present on that day's rows with labor.
    const match = withLabor.find((r) => r.source === configured);
    if (match) source = configured;
    else {
      const best = [...withLabor].sort((a, b) => num(b.labor_hours) - num(a.labor_hours) || num(b.labor_cost) - num(a.labor_cost))[0];
      source = best.source ?? configured;
    }
  } else {
    source = configured;
  }

  // A store has a labor source when a POS labor sync is on, or it uses CrooHQ time tracking.
  const hasPlugin = POS_SOURCES.includes(configured) || configured !== "punch_clock" || input.usesTimeTracking;
  // Punch clock configured but no time tracking and no POS sync = no labor plugin.
  if (!hasPlugin && source === "punch_clock" && withLabor.length === 0) source = null;

  const empty = rows.reduce((s, r) => s + num(r.labor_hours), 0) <= 0 && rows.reduce((s, r) => s + num(r.labor_cost), 0) <= 0;

  let emptyMessage: string | null = null;
  if (empty && !input.isClosedDay) emptyMessage = hasPlugin ? NO_LABOR_COLLECTED : NO_LABOR_PLUGIN;

  return { source, badge: laborSourceBadge(source), emptyMessage };
}

export function laborBadgeHtml(badge: string | null): string {
  if (!badge) return "";
  return `<p style="margin:6px 0 0;text-align:right;"><span style="display:inline-block;padding:2px 8px;border-radius:10px;background:#f0ebe1;color:#888;font-size:10px;font-weight:600;letter-spacing:0.3px;">${badge}</span></p>`;
}

/** Weekday of a YYYY-MM-DD date, 0 = Sunday (matches location_hours.day_of_week / extract(dow)). */
export function dowOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Reads what the decision needs. Read-only. Any lookup error falls back safely:
 * source -> punch_clock rule from integrations; closed -> not closed when unknown.
 */
export async function loadLaborBoxDisplay(
  supabase: any,
  locationId: string,
  entryDate: string,
  rows: LaborRow[] | null | undefined,
): Promise<LaborBoxDisplay> {
  let configured: string | null = null;
  try {
    const { data, error } = await supabase.rpc("labor_source_for", { _location_id: locationId });
    if (!error && typeof data === "string") configured = data;
  } catch (_) { /* fall through */ }
  if (!configured) {
    try {
      const { data } = await supabase.from("location_integrations").select("id, integration_type, is_active, credentials, created_at").eq("location_id", locationId);
      configured = laborSourceFromIntegrations(data);
    } catch (_) { configured = "punch_clock"; }
  }

  let usesTimeTracking = true;
  if (configured === "punch_clock") {
    // Evidence of CrooHQ time tracking: a paired (not revoked) punch clock tablet,
    // or any past punch_clock labor_cache row with hours or cost above zero.
    // If a lookup fails, assume time tracking so a real store is never labeled "No labor plugin".
    let evidence = false;
    let lookupFailed = false;
    try {
      const { count, error } = await supabase.from("punch_clock_devices").select("id", { count: "exact", head: true }).eq("location_id", locationId).is("revoked_at", null);
      if (error) lookupFailed = true;
      evidence = (count || 0) > 0;
    } catch (_) { lookupFailed = true; }
    if (!evidence) {
      try {
        const { data, error } = await supabase.from("labor_cache").select("labor_hours, labor_cost").eq("location_id", locationId).eq("source", "punch_clock").or("labor_hours.gt.0,labor_cost.gt.0").limit(1);
        if (error) lookupFailed = true;
        evidence = (data || []).length > 0;
      } catch (_) { lookupFailed = true; }
    }
    usesTimeTracking = evidence || lookupFailed;
  }

  let isClosedDay = false;
  try {
    const { data } = await supabase.from("location_hours").select("is_closed").eq("location_id", locationId).eq("day_of_week", dowOf(entryDate));
    isClosedDay = (data || []).some((h: any) => h.is_closed === true);
  } catch (_) { /* ignore */ }
  if (!isClosedDay) {
    try {
      const { data, error } = await supabase.rpc("_is_store_closed", { _location_id: locationId, _date: entryDate });
      if (!error && data === true) isClosedDay = true;
    } catch (_) { /* ignore */ }
  }

  return decideLaborBox({ rows, configuredSource: configured, usesTimeTracking, isClosedDay });
}
