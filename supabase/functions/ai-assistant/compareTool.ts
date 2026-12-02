// Theo Dashboards Phase 2: shared Reports metrics, JWT-scoped stores, read-only comparisons.
// All data reads use the asking user; labor dollars never enter a payload.
import { DateTime } from "npm:luxon@3";
import { periodBounds } from "../_shared/salesPeriodSnapshot.ts";
import { periodSalesTotals, grossFromRange, periodAvgTicket, periodChange } from "../_shared/reports/periodTotals.ts";
import { runQueryTaskHistory } from "./taskHistoryTool.ts";

import { METRIC_REGISTRY, COMPARE_METRIC_KEYS, MAX_SALES_DAYS, MAX_PRODUCT_MIX_DAYS, MAX_CHECKLIST_DAYS, GROSS_FOOTNOTE, normalizeMetrics, aggregateMix, mixShare, deriveMetricTotals, combineMetricTotals, type CompareMetric, type MetricTotals } from "../_shared/reports/metricRegistry.ts";
import { loadComparisonScope, selectComparisonStores, type ComparisonStore } from "./compareScope.ts";
export { COMPARE_METRIC_KEYS, MAX_SALES_DAYS, MAX_PRODUCT_MIX_DAYS, MAX_CHECKLIST_DAYS, GROSS_FOOTNOTE, normalizeMetrics, aggregateMix };
export type { CompareMetric };

export const COMPARE_METRICS_TOOL = {
  type: "function",
  function: {
    name: "compare_metrics",
    description: "Compare metrics between two periods for permitted stores (default: current store; a store, brand or organization name narrows scope; all stores uses only the caller's store list) and show them as a table card on screen (chat and voice). Use for ANY comparison, side-by-side, 'X vs Y', 'this week vs last week', 'compared to last year', or 'table of' question about net sales, gross sales, labor hours, labor %, guests, average ticket, product mix (items) or checklist completion. Put combined sales and labor (net sales, guests, avg ticket, labor hours and labor %) in ONE call/card. Supports named months, first full Monday–Sunday week of a month, trailing N days/weeks, before/after a date, weekdays/weekends, ranking by A or change. For weekdays vs weekends in ONE card, use the same date range with period_a.days_of_week=[1,2,3,4,5] and period_b.days_of_week=[6,7]; top-level days_of_week additionally filters both periods. Never compute dates or differences yourself; this tool does the math. Labor dollars are never on the card. Checklist periods max 14 days; product mix periods max 31 days.",
    parameters: {
      type: "object",
      properties: {
        location_id: { type: "string", description: "Optional requested store UUID; never grants access" },
        scope: { type: "string", description: "Store, brand or organization name; all stores / all locations / all brands; other_stores for this store vs my other stores. Omit for current store." },
        location_ids: { type: "array", items: { type: "string" }, description: "Optional requested stores, restricted to the server selector scope." },
        sort: { type: "string", enum: ["a", "change", "top_movers"], description: "Rank stores by A or change; product top_movers ranks largest absolute net-sales change." },
        days_of_week: { type: "array", items: { type: "integer", minimum: 1, maximum: 7 }, description: "ISO weekdays: Mon=1 to Sun=7. Weekdays=[1,2,3,4,5], weekend=[6,7]; applied to both periods and all metrics." },
        metrics: { type: "array", items: { type: "string", enum: [...COMPARE_METRIC_KEYS] }, description: "Which metrics to compare. Send only what the manager asked for; 'sales' = net_sales, 'labor' = labor_hours + labor_pct." },
        period_a: {
          type: "object",
          description: "First period (usually the more recent one).",
          properties: {
            days_of_week: { type: "array", items: { type: "integer", minimum: 1, maximum: 7 }, description: "Filter A only by ISO weekday; also restricted by top-level days_of_week if supplied." },
            period: { type: "string", enum: ["day", "week", "month", "custom", "first_week", "trailing", "after", "before"], description: "day / week (Mon–Sun) / month, or custom with start_date+end_date" },
            month: { type: "integer", minimum: 1, maximum: 12 }, year: { type: "integer", description: "Explicit year for a named month" },
            months_ago: { type: "integer", minimum: 0, description: "Month offset, e.g. 1 = last month" },
            count: { type: "integer", minimum: 1, maximum: 400 }, unit: { type: "string", enum: ["days", "weeks"] },
            date: { type: "string", description: "YYYY-MM-DD inside the day/week/month (default: today's business date)" },
            start_date: { type: "string", description: "Custom start YYYY-MM-DD" },
            end_date: { type: "string", description: "Custom end YYYY-MM-DD" },
          },
          required: ["period"],
        },
        period_b: {
          type: "object",
          description: "Second period. Either the same shape as period_a, or { compare_to: 'prior' | 'last_year' } to resolve it from period_a on the server (prior = previous day-of-week last week / previous week / previous month; last_year = 364 days earlier, or the same month last year).",
          properties: {
            days_of_week: { type: "array", items: { type: "integer", minimum: 1, maximum: 7 }, description: "Filter B only by ISO weekday; also restricted by top-level days_of_week if supplied." },
            align: { type: "string", enum: ["same_days", "full"], description: "Default same_days if A is in progress; full preserves all of B." },
            month: { type: "integer", minimum: 1, maximum: 12 }, year: { type: "integer" }, months_ago: { type: "integer", minimum: 0 },
            count: { type: "integer", minimum: 1, maximum: 400 }, unit: { type: "string", enum: ["days", "weeks"] },
            compare_to: { type: "string", enum: ["prior", "last_year"] },
            period: { type: "string", enum: ["day", "week", "month", "custom", "first_week", "trailing", "after", "before"] },
            date: { type: "string" },
            start_date: { type: "string" },
            end_date: { type: "string" },
          },
        },
        item: { type: "string", description: "Optional product-mix item name filter (product_mix only)" },
        checklist: { type: "string", description: "Optional checklist title filter (checklist_completion only)" },
      },
      required: ["metrics", "period_a"],
    },
  },
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const D = (s: string, zone: string) => DateTime.fromFormat(s, "yyyy-MM-dd", { zone });
const F = (d: any) => d.toFormat("yyyy-MM-dd");
export function daysIn(start: string, end: string): number {
  return Math.round(D(end, "UTC").diff(D(start, "UTC"), "days").days) + 1;
}

export interface ResolvedPeriod { kind: "day" | "week" | "month" | "custom" | "first_week" | "trailing" | "after" | "before"; start: string; end: string; label: string; in_progress: boolean }

function fmtRange(start: string, end: string, zone: string): string {
  const a = D(start, zone), b = D(end, zone);
  if (start === end) return a.toFormat("EEE MMM d");
  if (a.year !== b.year) return `${a.toFormat("MMM d, yyyy")}–${b.toFormat("MMM d, yyyy")}`;
  if (a.month === b.month) return `${a.toFormat("MMM d")}–${b.toFormat("d")}`;
  return `${a.toFormat("MMM d")}–${b.toFormat("MMM d")}`;
}

/** Period A from args, in the store time zone and business date. In-progress periods end at today. */
export function resolvePeriod(p: any, today: string, zone: string): ResolvedPeriod | { error: string } {
  const kind = p?.period;
  if (kind === "first_week" || (kind === "month" && (p.month != null || p.months_ago != null))) {
    if (p.months_ago != null && (!Number.isInteger(p.months_ago) || p.months_ago < 0 || p.months_ago > 120)) return { error: "Invalid month offset." };
    if (p.month != null && (!Number.isInteger(p.month) || p.month < 1 || p.month > 12 || !Number.isInteger(p.year))) return { error: "A named month needs month (1–12) and year." };
    const month = p.month != null ? D(`${p.year}-${String(p.month).padStart(2, "0")}-01`, zone) : D(p.date || today, zone).minus({ months: p.months_ago || 0 }).startOf("month");
    if (!month.isValid) return { error: "Invalid month." };
    if (kind === "month") return resolvePeriod({ period: "month", date: F(month) }, today, zone);
    const start = month.plus({ days: (8 - month.weekday) % 7 }), fullEnd = start.plus({ days: 6 });
    if (F(start) > today) return { error: "That period hasn't started yet." };
    const inProgress = F(fullEnd) >= today;
    return { kind, start: F(start), end: inProgress ? today : F(fullEnd), label: `First week of ${month.toFormat("MMM")}${inProgress ? " (to date)" : ""}`, in_progress: inProgress };
  }
  if (["trailing", "after", "before"].includes(kind)) {
    if (!Number.isInteger(p.count) || p.count < 1 || p.count > MAX_SALES_DAYS || (p.unit != null && !["days", "weeks"].includes(p.unit))) return { error: "Choose a positive count and days or weeks." };
    const length = p.count * (p.unit === "weeks" ? 7 : 1);
    const anchor = D(p.date || today, zone);
    if (!anchor.isValid || (p.date && !DATE_RE.test(p.date))) return { error: "Invalid date." };
    const start = kind === "after" ? anchor : kind === "before" ? anchor.minus({ days: length }) : anchor.minus({ days: length - 1 });
    const fullEnd = kind === "before" ? anchor.minus({ days: 1 }) : kind === "after" ? anchor.plus({ days: length - 1 }) : anchor;
    if (F(start) > today) return { error: "That period hasn't started yet." };
    const end = F(fullEnd) > today ? today : F(fullEnd);
    const inProgress = kind === "after" && F(fullEnd) >= today;
    return { kind, start: F(start), end, label: `${kind === "trailing" ? "Trailing" : kind === "after" ? "After" : "Before"} ${kind === "trailing" ? `${p.count} ${p.unit || "days"}` : anchor.toFormat("MMM d")} (${length} days)${inProgress ? " (to date)" : ""}`, in_progress: inProgress };
  }
  if (!["day", "week", "month", "custom"].includes(kind)) return { error: "Each period needs period: day, week, month or custom." };
  if (kind === "custom") {
    const s = p?.start_date, e = p?.end_date || p?.start_date;
    if (!DATE_RE.test(String(s || "")) || !DATE_RE.test(String(e || ""))) return { error: "Custom periods need start_date and end_date as YYYY-MM-DD." };
    if (e < s) return { error: "end_date is before start_date." };
    if (!D(s, zone).isValid || !D(e, zone).isValid) return { error: "Invalid date." };
    if (s > today) return { error: "That period hasn't started yet." };
    const end = e > today ? today : e;
    return { kind, start: s, end, label: fmtRange(s, end, zone), in_progress: e >= today };
  }
  const date = p?.date && DATE_RE.test(p.date) ? p.date : today;
  if (!D(date, zone).isValid) return { error: "Invalid date." };
  if (date > today) return { error: "That period hasn't started yet." };
  const b = periodBounds(date, zone);
  const [s, e] = kind === "day" ? [date, date] : kind === "week" ? [b.weekStart, b.weekEnd] : [b.monthStart, b.monthEnd];
  const inProgress = e >= today;
  const end = inProgress ? today : e;
  const label = kind === "day" ? (date === today ? "Today" : fmtRange(s, s, zone))
    : kind === "week" ? (s <= today && today <= e ? "This week" : `Week of ${D(s, zone).toFormat("MMM d")}`)
    : (s <= today && today <= e ? "This month" : D(s, zone).toFormat("MMMM yyyy"));
  return { kind, start: s, end, label: inProgress && kind !== "day" ? `${label} (to date)` : label, in_progress: inProgress };
}

/** Period B from period A: prior period or last year, cut to the same elapsed days when A is in progress. */
export function resolveRelative(a: ResolvedPeriod, compareTo: string, zone: string, align: "same_days" | "full" = "same_days"): ResolvedPeriod {
  const elapsed = daysIn(a.start, a.end);
  let s: any, fullEnd: any, label: string;
  const A = D(a.start, zone);
  if (compareTo === "last_year") {
    if (a.kind === "month") { s = A.minus({ years: 1 }).startOf("month"); fullEnd = s.endOf("month"); }
    else { s = A.minus({ days: 364 }); fullEnd = D(a.kind === "week" ? F(A.plus({ days: 6 })) : a.end, zone).minus({ days: 364 }); if (a.kind === "custom") fullEnd = D(a.end, zone).minus({ days: 364 }); }
    label = a.kind === "day" ? "Same day last year" : a.kind === "week" ? "Same week last year" : a.kind === "month" ? s.toFormat("MMMM yyyy") : "Last year";
  } else {
    if (a.kind === "day") { s = A.minus({ days: 7 }); fullEnd = s; label = `Last ${s.toFormat("EEEE")}`; }
    else if (a.kind === "week" || a.kind === "first_week") { s = A.minus({ days: 7 }); fullEnd = s.plus({ days: 6 }); label = "Last week"; }
    else if (a.kind === "month") { s = A.minus({ months: 1 }).startOf("month"); fullEnd = s.endOf("month"); label = s.toFormat("MMMM yyyy"); }
    else { s = A.minus({ days: elapsed }); fullEnd = A.minus({ days: 1 }); label = "Prior period"; }
  }
  let end = fullEnd;
  if (align === "same_days" && a.in_progress && a.kind !== "custom" && a.kind !== "day") {
    const cut = s.plus({ days: elapsed - 1 });
    if (cut < end) end = cut;
  }
  const startS = F(s), endS = F(end);
  const sameDays = a.in_progress && a.kind !== "day" && endS !== F(fullEnd);
  return { kind: a.kind, start: startS, end: endS, label: sameDays ? `${label} (same days)` : label, in_progress: false };
}

export function alignPeriod(a: ResolvedPeriod, b: ResolvedPeriod, align?: string): ResolvedPeriod {
  if (!a.in_progress || a.kind === "day" || align === "full") return b;
  const cut = F(D(b.start, "UTC").plus({ days: daysIn(a.start, a.end) - 1 }));
  return cut < b.end ? { ...b, end: cut, label: `${b.label} (same days)` } : b;
}
export function filterComparisonDays(rows: any[], days: number[] | undefined, field: string, zone: string): any[] {
  if (!days?.length) return rows;
  return rows.filter(r => days.includes(D(r[field], zone).weekday));
}

function filteredPeriodLabel(period: ResolvedPeriod, days: number[] | undefined): string {
  if (!days) return period.label;
  const unique = [...new Set(days)].sort();
  if (unique.join() === "1,2,3,4,5") return "Weekdays (Mon–Fri)";
  if (unique.join() === "6,7") return "Weekends (Sat–Sun)";
  const names = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return `${period.label} (${unique.map(d => names[d - 1]).join(", ")})`;
}

export interface PeriodValues {
  net_sales: number | null; gross_sales: number | null; gross_note?: string;
  labor_hours: number | null; labor_pct: number | null; labor_note?: string;
  guest_count: number | null; avg_ticket: number | null; sales_days: number;
}

/** Pure: build one period's values. labor = get_store_labor rows (hours + cost) or null when refused. */
export function periodValues(salesRows: any[], grossRaw: unknown, grossErr: boolean, laborRows: any[] | null, singleDay: boolean): PeriodValues {
  const t = periodSalesTotals(salesRows);
  const g = grossErr ? null : grossFromRange(grossRaw);
  const gross = g?.gross ?? null;
  const values = deriveMetricTotals({ ...t, gross }, periodAvgTicket(salesRows, singleDay), laborRows);
  const { laborCost: _privateCost, ...visible } = values;
  const gross_note = grossErr ? "Gross isn't available for your role." : !g || g.salesDays === 0 ? "No sales in this period."
    : gross == null ? `Gross is missing a piece on ${g.salesDays - g.grossDays} of ${g.salesDays} days.` : undefined;
  const labor_note = laborRows == null ? "Theo can't see labor for this store right now." : values.labor_hours == null ? "No labor data for this period." : values.labor_pct == null ? "No sales, so no labor %." : undefined;
  return { ...visible, sales_days: t.salesDays, ...(gross_note ? { gross_note } : {}), ...(labor_note ? { labor_note } : {}) };
}

export interface CompareRow { key: string; label: string; unit: "usd" | "pct" | "hours" | "count"; a: number | null; b: number | null; change: number | null; change_pct: number | null; note?: string; a_units?: number | null; b_units?: number | null; a_share?: number | null; b_share?: number | null; share_change?: number | null; location_id?: string; metric_key?: string; current_store?: boolean }
export interface CompareGroup { key: string; title: string; unit: "usd" | "pct" | "hours" | "count"; rows: CompareRow[]; header?: CompareRow; note?: string; hidden_reason?: string }
export interface ComparePayload {
  kind: "theo_compare"; version: 1 | 2; prompt?: string; title: string; store_name: string;
  period_a: { label: string; start: string; end: string; range: string };
  period_b: { label: string; start: string; end: string; range: string };
  rows: CompareRow[]; groups: CompareGroup[]; notes: string[]; footnote?: string; spoken_summary: string;
}

const round = (v: number | null, dp = 2) => (v == null ? null : Math.round(v * 10 ** dp) / 10 ** dp);
export function metricRow(key: string, a: number | null, b: number | null, note?: string): CompareRow {
  const meta = METRIC_REGISTRY[key as CompareMetric] || { label: key, unit: "count" as const, decimals: 0 };
  const dp = meta.decimals;
  const ra = round(a, dp), rb = round(b, dp);
  const c = periodChange(ra, rb);
  // Labor % change is in points, not percent of percent.
  return { key, label: meta.label, unit: meta.unit, a: ra, b: rb, change: round(c.change, dp), change_pct: meta.unit === "pct" ? null : round(c.percent, 1), ...(note ? { note } : {}) };
}

/** Product mix: same aggregation as query_sales (names, qty, net sales; ranked by net sales). */
export function mixGroup(aRows: any[], bRows: any[], filter?: string, limit = 15, sort = "a"): CompareGroup {
  const A = aggregateMix(aRows), B = aggregateMix(bRows);
  const names = new Set([...A.items.keys(), ...B.items.keys()]);
  const q = (filter || "").trim().toLowerCase();
  let list = [...names].filter((n) => !q || n.toLowerCase().includes(q)).map((name) => {
    const a = A.items.get(name), b = B.items.get(name);
    const row = metricRow("net_sales", a ? a.sales : null, b ? b.sales : null);
    const shareA = mixShare(a?.sales ?? null, A.net), shareB = mixShare(b?.sales ?? null, B.net);
    return { ...row, a_share: round(shareA, 1), b_share: round(shareB, 1), share_change: shareA != null && shareB != null ? round(shareA - shareB, 1) : null, key: `item:${name}`, label: name, a_units: a ? a.quantity : null, b_units: b ? b.quantity : null };
  });
  // Ranked by period A net sales, then B (same order as the dashboard's Top Products by Sales).
  list.sort((x, y) => (sort === "top_movers" ? Math.abs(y.change ?? 0) - Math.abs(x.change ?? 0) : 0) || (y.a ?? -1) - (x.a ?? -1) || (y.b ?? -1) - (x.b ?? -1));
  const total = list.length;
  list = list.slice(0, limit);
  const notes: string[] = [];
  if (A.daysWithMix < A.days || B.daysWithMix < B.days) notes.push(`Item data covers ${A.daysWithMix} of ${A.days} days (A) and ${B.daysWithMix} of ${B.days} days (B).`);
  if (total > limit) notes.push(`Top ${limit} of ${total} items by ${sort === "top_movers" ? "absolute change" : "net sales"}.`);
  if (q && !total) notes.push(`No items matched "${filter}".`);
  return { key: "product_mix", title: METRIC_REGISTRY.product_mix.label, unit: "usd", rows: list, ...(notes.length ? { note: notes.join(" ") } : {}) };
}

/** Checklist completion from Tasks > History day results (runQueryTaskHistory kind=checklist). */
export function checklistPeriod(days: any[]): { avg: number | null; byTitle: Map<string, number> } {
  const daily = (days || []).map((d: any) => d.checklist_average_percent).filter((v: any) => typeof v === "number");
  const per = new Map<string, number[]>();
  for (const d of days || []) for (const c of d.checklists || []) {
    const arr = per.get(c.title) || []; arr.push(Number(c.percent) || 0); per.set(c.title, arr);
  }
  const byTitle = new Map<string, number>();
  for (const [t, arr] of per) byTitle.set(t, arr.reduce((s, v) => s + v, 0) / arr.length);
  return { avg: daily.length ? daily.reduce((s: number, v: number) => s + v, 0) / daily.length : null, byTitle };
}
export function checklistGroup(aDays: any[], bDays: any[], filter?: string): CompareGroup {
  const A = checklistPeriod(aDays), B = checklistPeriod(bDays);
  const q = (filter || "").trim().toLowerCase();
  const titles = [...new Set([...A.byTitle.keys(), ...B.byTitle.keys()])].filter((t) => !q || t.toLowerCase().includes(q)).sort();
  const pctRow = (key: string, label: string, a: number | null, b: number | null): CompareRow => {
    const ra = round(a, 0), rb = round(b, 0), c = periodChange(ra, rb);
    return { key, label, unit: "pct", a: ra, b: rb, change: round(c.change, 0), change_pct: null };
  };
  const rows = titles.map((t) => pctRow(`checklist:${t}`, t, A.byTitle.get(t) ?? null, B.byTitle.get(t) ?? null));
  return {
    key: "checklist_completion", title: METRIC_REGISTRY.checklist_completion.label, unit: "pct",
    header: pctRow("checklist_average", "Average (History)", A.avg, B.avg), rows,
    ...(q && !titles.length ? { note: `No checklists matched "${filter}".` } : {}),
  };
}

const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
function spokenValue(r: CompareRow, v: number): string {
  return r.unit === "usd" ? (r.key === "avg_ticket" ? `$${v.toFixed(2)}` : usd(v)) : r.unit === "pct" ? `${v.toFixed(1)}%` : r.unit === "hours" ? `${Math.round(v)} hours` : Math.round(v).toLocaleString("en-US");
}
/** Short, speakable headline + a few highlights. Numbers come only from the payload. */
export function spokenSummary(p: Omit<ComparePayload, "spoken_summary">): string {
  const out: string[] = [];
  const a = p.period_a.label.replace(/ \(to date\)$/, "").toLowerCase(), b = p.period_b.label.replace(/ \(same days\)$/, "").toLowerCase();
  const first = p.rows.filter((r) => r.a != null).slice(0, 3);
  first.forEach((r, i) => {
    const head = i === 0 ? `${r.label} ${/sales|guests/i.test(r.label) ? "were" : "was"} ${spokenValue(r, r.a ?? 0)} ${a}` : `${r.label} ${spokenValue(r, r.a ?? 0)}`;
    if (r.b == null || r.change == null) { out.push(`${head}; ${b} isn't available.`); return; }
    if (r.unit === "pct") {
      const pts = Math.abs(r.change);
      const better = r.key === "labor_pct" ? (r.change < 0 ? "better" : "higher") : (r.change > 0 ? "up" : "down");
      out.push(pts < 0.05 ? `${head}, the same as ${b}.` : `${head}, ${pts.toFixed(1)} ${pts === 1 ? "point" : "points"} ${better} than ${b}.`);
    } else if (r.change_pct == null) out.push(`${head}, compared with ${spokenValue(r, r.b)} ${b}.`);
    else {
      const pct = Math.abs(r.change_pct);
      out.push(pct < 0.5 ? `${head}, about the same as ${b}.` : `${head}, ${r.change > 0 ? "up" : "down"} ${Math.round(pct)}% from ${b}.`);
    }
  });
  const gross = p.rows.find((r) => r.key === "gross_sales");
  if (gross && (gross.a == null || gross.b == null) && gross.note) out.push("Gross isn't complete for one of these periods.");
  for (const g of p.groups) {
    if (g.hidden_reason) { out.push(g.hidden_reason); continue; }
    if (g.key === "checklist_completion" && g.header?.a != null) out.push(`Checklists averaged ${Math.round(g.header.a)}%${g.header.b != null ? ` versus ${Math.round(g.header.b)}%` : ""}.`);
    if (g.key === "product_mix" && g.rows[0]?.a != null) out.push(`Top item was ${g.rows[0].label}.`);
  }
  if (!out.length) out.push(`Here's ${a} compared with ${b}.`);
  return `${out.join(" ")} The table is on your screen.`;
}

export interface CompareDeps {
  /** Signed-in user's client (anon key + Authorization). Every data read uses this. */
  userClient: any;
  /** Service client: ONLY for has_location_access(user, store). */
  admin: any;
  /** From the request JWT (supabase.auth.getUser), never from the client body. */
  userId: string;
  /** The conversation's current store. */
  locationId: string;
  storeName?: string | null;
  timezone: string;
  today: string;
  /** Existing get_store_labor path (signed-in user; blended for Scheduling Manager). Rows with hours + cost. */
  fetchLabor: (locationId: string, start: string, end: string) => Promise<{ rows: any[] | null; error: string | null }>;
  /** Tasks > History close time for the store (location_hours), read with the user client. */
  closeTime?: string | null;
  now?: Date;
}

async function runStoreComparison(args: any, deps: CompareDeps) {
  const fail = (error: string) => ({ for_theo: { error }, card: null });
  const loc = deps.locationId;
  if (!loc || !deps.userId) return fail("No store selected.");
  const { metrics, refused } = normalizeMetrics(args?.metrics);
  if (!metrics.length) return fail(refused[0] || "Pick at least one metric: net sales, gross sales, labor hours, labor %, guests, average ticket, product mix or checklist completion.");
  const zone = deps.timezone;
  const A = resolvePeriod(args?.period_a, deps.today, zone);
  if ("error" in A) return fail(A.error);
  let B: ResolvedPeriod | { error: string };
  const pb = args?.period_b;
  if (!pb || pb.compare_to || !pb.period) B = resolveRelative(A, pb?.compare_to === "last_year" ? "last_year" : "prior", zone, pb?.align);
  else { B = resolvePeriod(pb, deps.today, zone); if (!("error" in B)) B = alignPeriod(A, B, pb?.align); }
  if ("error" in B) return fail(B.error);
  const days = args?.days_of_week;
  const periodDaysA = args?.period_a?.days_of_week, periodDaysB = pb?.days_of_week;
  if ([days, periodDaysA, periodDaysB].some(ds => ds != null && (!Array.isArray(ds) || !ds.length || ds.some((d: any) => !Number.isInteger(d) || d < 1 || d > 7)))) return fail("days_of_week must contain ISO weekdays 1–7.");
  const effectiveDays = (own: number[] | undefined): number[] | undefined => own && days ? own.filter(d => days.includes(d)) : own ?? days;
  const daysA = effectiveDays(periodDaysA), daysB = effectiveDays(periodDaysB);
  const lenA = daysIn(A.start, A.end), lenB = daysIn(B.start, B.end);
  if (Math.max(lenA, lenB) > MAX_SALES_DAYS) return fail(`Each period can be at most ${MAX_SALES_DAYS} days.`);

  const notes: string[] = [...refused];
  const scalar = metrics.filter((m) => m !== "product_mix" && m !== "checklist_completion");
  const wantMix = metrics.includes("product_mix"), wantCl = metrics.includes("checklist_completion");
  const needSales = scalar.some((m) => m !== "labor_hours") || wantMix;
  const needLabor = scalar.includes("labor_hours") || scalar.includes("labor_pct");
  const needGross = scalar.includes("gross_sales");
  const mixOk = Math.max(lenA, lenB) <= MAX_PRODUCT_MIX_DAYS;
  const clOk = Math.max(lenA, lenB) <= MAX_CHECKLIST_DAYS;
  const cols = "sale_date, net_sales, guest_count, gross_sales, avg_ticket" + (wantMix && mixOk ? ", product_mix" : "");
  const db = deps.userClient;
  const readSales = (p: ResolvedPeriod) => needSales || needLabor
    ? db.from("sales_cache").select(cols).eq("location_id", loc).gte("sale_date", p.start).lte("sale_date", p.end).order("sale_date")
    : Promise.resolve({ data: [], error: null });
  const readGross = (p: ResolvedPeriod) => needGross ? db.rpc("get_gross_sales_range", { _location_id: loc, _start: p.start, _end: p.end }) : Promise.resolve({ data: null, error: null });
  const readLabor = (p: ResolvedPeriod) => needLabor ? deps.fetchLabor(loc, p.start, p.end) : Promise.resolve({ rows: [], error: null });
  const readChecklists = (p: ResolvedPeriod) => wantCl && clOk
    ? runQueryTaskHistory(db, { location_id: loc, start_date: p.start, end_date: p.end, kind: "checklist" }, { timezone: zone, closeTime: deps.closeTime ?? null, today: deps.today, now: deps.now || new Date() })
    : Promise.resolve(null);
  const [sA, sB, gA, gB, lA, lB, cA, cB, storeRes] = await Promise.all([
    readSales(A), readSales(B), readGross(A), readGross(B), readLabor(A), readLabor(B), readChecklists(A), readChecklists(B),
    deps.storeName ? Promise.resolve({ data: { name: deps.storeName } }) : db.from("locations").select("name").eq("id", loc).maybeSingle(),
  ]);
  if (sA.error || sB.error) return fail("Sales for this store couldn't be loaded.");
  // An empty intersection selects no days, not every day.
  const filtered = (rows: any[], ds: number[] | undefined, field: string) => ds?.length === 0 ? [] : filterComparisonDays(rows, ds, field, zone);
  sA.data = filtered(sA.data || [], daysA, "sale_date");
  sB.data = filtered(sB.data || [], daysB, "sale_date");
  lA.rows = lA.rows == null ? null : filtered(lA.rows, daysA, "date");
  lB.rows = lB.rows == null ? null : filtered(lB.rows, daysB, "date");
  if (cA?.days) cA.days = filtered(cA.days, daysA, "date");
  if (cB?.days) cB.days = filtered(cB.days, daysB, "date");
  const raw = (rows: any[]) => { const t = periodSalesTotals(rows); return { gross_sales: t.gross, sales_days: t.salesDays, gross_days: t.grossDays }; };
  if (daysA) gA.data = raw(sA.data);
  if (daysB) gB.data = raw(sB.data);
  const vA = periodValues(sA.data || [], gA.data, !!gA.error, lA.error ? null : lA.rows, A.start === A.end);
  const vB = periodValues(sB.data || [], gB.data, !!gB.error, lB.error ? null : lB.rows, B.start === B.end);
  const rows: CompareRow[] = scalar.map((m) => {
    const note = m === "gross_sales" ? (vA.gross_note || vB.gross_note) : m.startsWith("labor") ? (vA.labor_note || vB.labor_note) : undefined;
    return metricRow(m, (vA as any)[m], (vB as any)[m], note);
  });
  const groups: CompareGroup[] = [];
  if (wantMix) {
    if (!mixOk) groups.push({ key: "product_mix", title: METRIC_REGISTRY.product_mix.label, unit: "usd", rows: [], hidden_reason: `Product mix compares at most ${MAX_PRODUCT_MIX_DAYS} days per period. Try a shorter range.` });
    else groups.push(mixGroup(sA.data || [], sB.data || [], args?.item, 15, args?.sort));
  }
  if (wantCl) {
    if (!clOk) groups.push({ key: "checklist_completion", title: METRIC_REGISTRY.checklist_completion.label, unit: "pct", rows: [], hidden_reason: `That's too long for checklists. Checklist history covers at most ${MAX_CHECKLIST_DAYS} days per period.` });
    else if (cA?.error || cB?.error) groups.push({ key: "checklist_completion", title: METRIC_REGISTRY.checklist_completion.label, unit: "pct", rows: [], hidden_reason: "Checklist history couldn't be loaded." });
    else groups.push(checklistGroup(cA?.days || [], cB?.days || [], args?.checklist));
  }
  if (A.in_progress && A.kind === "day") notes.push("Today is still in progress.");
  const storeName = String(storeRes?.data?.name || deps.storeName || "This store");
  const title = rows.length === 1 && !groups.length ? rows[0].label : groups.length === 1 && !rows.length ? groups[0].title : "Comparison";
  const base = {
    kind: "theo_compare" as const, version: 2 as const, title, store_name: storeName,
    period_a: { label: filteredPeriodLabel(A, daysA), start: A.start, end: A.end, range: fmtRange(A.start, A.end, zone) },
    period_b: { label: filteredPeriodLabel(B, daysB), start: B.start, end: B.end, range: fmtRange(B.start, B.end, zone) },
    rows, groups, notes, ...(scalar.includes("gross_sales") ? { footnote: GROSS_FOOTNOTE } : {}),
  };
  const card: ComparePayload = { ...base, spoken_summary: spokenSummary(base) };
  const compact = (r: CompareRow) => ({ label: r.label, a: r.a, b: r.b, change: r.change, change_pct: r.change_pct, ...(r.note ? { note: r.note } : {}), ...(r.a_units != null || r.b_units != null ? { a_units: r.a_units, b_units: r.b_units } : {}) });
  return {
    card,
    internal: {
      a: deriveMetricTotals({ ...periodSalesTotals(sA.data), gross: vA.gross_sales }, vA.avg_ticket, lA.error ? null : lA.rows),
      b: deriveMetricTotals({ ...periodSalesTotals(sB.data), gross: vB.gross_sales }, vB.avg_ticket, lB.error ? null : lB.rows),
      salesA: sA.data, salesB: sB.data, daysA: cA?.days || [], daysB: cB?.days || [],
    },
    for_theo: {
      status: "card_shown",
      period_a: card.period_a, period_b: card.period_b,
      rows: rows.map(compact),
      groups: groups.map((g) => ({ title: g.title, ...(g.hidden_reason ? { hidden_reason: g.hidden_reason } : {}), ...(g.header ? { average: compact(g.header) } : {}), rows: g.rows.slice(0, 10).map(compact), ...(g.note ? { note: g.note } : {}) })),
      notes,
      spoken_summary: card.spoken_summary,
      next: "The comparison table is already on the manager's screen. Reply with spoken_summary (you may shorten it). Do NOT write a markdown table, do not repeat every row, and never compute or change any number. Labor % changes are in points.",
    },
  };
}

/** One authorization scope for every store; no args/body can widen it. */
export async function runCompareMetrics(args: any, deps: CompareDeps): Promise<{ for_theo: any; card: ComparePayload | null }> {
  const fail = (error: string) => ({ for_theo: { error }, card: null });
  if (!deps.userId || !deps.locationId) return fail("No store selected.");
  const scope = await loadComparisonScope(deps.userClient, deps.admin, deps.userId);
  if (scope.error) return fail(scope.error);
  const selection = selectComparisonStores(scope.stores, args, deps.locationId);
  if (selection.error) return fail(selection.error);
  const results: { store: ComparisonStore; card: ComparePayload; for_theo: any; internal: { a: MetricTotals; b: MetricTotals; salesA: any[]; salesB: any[]; daysA: any[]; daysB: any[] } }[] = [];
  // Bound concurrency/load: stores run sequentially; each store's period reads run together.
  for (const store of selection.stores) {
    let context = { ...deps, locationId: store.id, storeName: store.name };
    if (store.id !== deps.locationId) {
      const [settings, business] = await Promise.all([
        deps.userClient.from("location_settings").select("timezone").eq("location_id", store.id).maybeSingle(),
        deps.userClient.rpc("business_date", { _location_id: store.id }),
      ]);
      if (settings.error || business.error || !settings.data?.timezone || typeof business.data !== "string") return fail(`The local date for ${store.name} couldn't be loaded.`);
      context = { ...context, timezone: settings.data.timezone, today: business.data };
      const dow = D(context.today, context.timezone).weekday % 7;
      const hours = await deps.userClient.from("location_hours").select("close_time").eq("location_id", store.id).eq("day_of_week", dow).maybeSingle();
      if (hours.error) return fail(`The hours for ${store.name} couldn't be loaded.`);
      context.closeTime = hours.data?.close_time ?? null;
    }
    const result = await runStoreComparison(args, context);
    if (!result.card || !("internal" in result)) return { card: null, for_theo: result.for_theo };
    results.push({ store, ...result });
  }
  const first = results[0];
  if (!first) return fail("No stores selected.");
  if (results.length === 1) return { card: first.card, for_theo: first.for_theo };
  const a = combineMetricTotals(results.map(r => r.internal.a)), b = combineMetricTotals(results.map(r => r.internal.b));
  const { metrics } = normalizeMetrics(args.metrics);
  const scalar = metrics.filter(m => m !== "product_mix" && m !== "checklist_completion");
  const groups: CompareGroup[] = scalar.map(m => {
    const rows = results.map(r => ({ ...metricRow(m, r.internal.a[m as keyof MetricTotals], r.internal.b[m as keyof MetricTotals]),
      ...((r.card.period_a.start !== first.card.period_a.start || r.card.period_a.end !== first.card.period_a.end || r.card.period_b.start !== first.card.period_b.start || r.card.period_b.end !== first.card.period_b.end) ? { note: `${r.card.period_a.range} vs ${r.card.period_b.range}` } : {}),
      key: `${m}:${r.store.id}`, metric_key: m, label: r.store.name, location_id: r.store.id, current_store: r.store.id === deps.locationId }));
    rows.sort((x, y) => ((args.sort === "change" ? y.change : y.a) ?? -Infinity) - ((args.sort === "change" ? x.change : x.a) ?? -Infinity));
    const header = metricRow(m, a[m as keyof MetricTotals], b[m as keyof MetricTotals]);
    header.label = "Combined total";
    if (header.a == null || header.b == null) header.note = "Combined total requires data for every selected store.";
    return { key: m, title: METRIC_REGISTRY[m].label, unit: METRIC_REGISTRY[m].unit, header, rows };
  });
  if (metrics.includes("product_mix")) groups.push(first.card.groups.find(g => g.key === "product_mix")?.hidden_reason
    ? first.card.groups.find(g => g.key === "product_mix") as CompareGroup
    : mixGroup(results.flatMap(r => r.internal.salesA), results.flatMap(r => r.internal.salesB), args.item, 15, args.sort));
  if (metrics.includes("checklist_completion")) {
    const hidden = results.map(r => r.card.groups.find(g => g.key === "checklist_completion")).find(g => g?.hidden_reason);
    groups.push(hidden || checklistGroup(results.flatMap(r => r.internal.daysA), results.flatMap(r => r.internal.daysB), args.checklist));
  }
  const storeName = args.scope && !/^(all|other_stores)/i.test(args.scope) ? `${args.scope} · ${results.length} stores` : `All ${results.length} stores`;
  const card: ComparePayload = { ...first.card, version: 2, title: "Store comparison", store_name: storeName, rows: [], groups,
    notes: [...new Set([...results.flatMap(r => r.card.notes), "Each store uses its own local business date."])] };
  card.spoken_summary = `${storeName}. ` + spokenSummary({ ...card, rows: groups.flatMap(g => g.header ? [{ ...g.header, label: g.title }] : []) });
  return { card, for_theo: { status: "card_shown", ...card, next: "Reply with spoken_summary. The card already shows the stores. Never compute dates or numbers yourself." } };
}
