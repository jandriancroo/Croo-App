// @ts-nocheck
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { QUERY_TASK_HISTORY_TOOL, runQueryTaskHistory } from "./taskHistoryTool.ts";
import { QUERY_CHECKLIST_ITEMS_TOOL, runQueryChecklistItems } from "./checklistItemsTool.ts";
import { COMPARE_METRICS_TOOL, runCompareMetrics } from "./compareTool.ts";
import { getDateDayOfWeekInTimezone } from "../_shared/taskHistory/helpers.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { findShifts, candidatesScreen, buildCoverProposal } from "./cover.ts";
import { buildAddProposal, buildDeleteProposal, buildSwapProposal, buildChangeProposal } from "./shifts.ts";
import { buildEventProposal, recheckEvent, undoEventCheck } from "./events.ts";
import { buildPunchProposal, recheckPunch, checkPunchUndo, PROPOSE_PUNCH_TOOL } from "./punches.ts";
import { buildNudgeProposal, PROPOSE_NUDGE_TOOL } from "./nudges.ts";
import { buildAnnouncementProposal, recheckAnnouncement, PROPOSE_ANNOUNCEMENT_TOOL } from "./announcements.ts";
import { findChats, readChat, buildMessageProposal, recheckMessage, FIND_CHATS_TOOL, READ_CHAT_TOOL, PROPOSE_MESSAGE_TOOL } from "./messages.ts";
import { roleForUser, theoActionsAt, NO_ACTIONS } from "../_shared/theoActions.ts";
import { getWageVisibility, getBlendedRate } from "../_shared/wageVisibility.ts";
import { isReadOnlyTool, runToolsSplit } from "./toolSplit.ts";
import { offeredActionReadTools } from "./actionReadTools.ts";
import { isWarmPing, warmResponse } from "../_shared/warm.ts";
import { bridge, readStreamedRound, streamEligible, wantsStream, type Streamer } from "./sseBridge.ts";
import { splitNames, fuzzyPeople } from "../_shared/nudgePlan.ts";
import { clockedInUserIds } from "../_shared/onClock.ts";
import { DateTime } from "npm:luxon@3";
import { computePace, resolveGoal, storeNow } from "../_shared/cubeMetrics.ts";
import { paceStatus as sharedPaceStatus, laborTotals, dashboardHourly } from "../_shared/periodMetrics.ts";
import { readSalesPeriods, salesPeriodLines, periodBounds } from "../_shared/salesPeriodSnapshot.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version, x-region",
};

const AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
// Theo's brain. Chosen by Jordan after the Oct 2 2026 bake-off (Luna + action guard). Reasoning must stay off with tools.
const THEO_MODEL = "openai/gpt-6-luna";

// ─────────────────────────────────────────────────────────────────────────────
// MIRROR OF src/utils/countItemValue.ts — keep in sync.
// Single source of truth for valuing a count item. See countItemValue.test.ts
// for the canonical test cases. Edits here without updating the TS twin will
// silently desynchronize Period view, Review view, COGS report, and AI answers.
// ─────────────────────────────────────────────────────────────────────────────
interface LegForValue {
  entered_cases: number | null;
  entered_units: number | null;
  entered_inner_packs?: number | null;
  quantity_common: number | null;
  pack_quantity_at_count: number | null;
  inner_pack_quantity_at_count?: number | null;
  cost_at_count?: number | null;
}

function calculateCountItemValue(ci: any, item: any, conversion: any, forceLiveData: boolean = false, legs?: LegForValue[] | null): number {
  // Multi-config leg-aware branch — mirror of src/utils/countItemValue.ts §3.2/3.3.
  // When legs[] is non-empty AND item is not a recipe, value = Σ per-leg valuation.
  // Each leg recurses as a synthetic single-row ci with lens/conversion null; cost
  // falls back to ci.cost_at_count (shared across legs per §3.3).
  // Recipes are guarded out — they never multi-config.
  if (legs && legs.length > 0 && !item?.is_recipe) {
    const legItem = { ...(item || {}), lens: null };
    let total = 0;
    for (const leg of legs) {
      const legCi = {
        quantity: leg.quantity_common,
        entered_cases: leg.entered_cases,
        entered_units: leg.entered_units,
        entered_inner_packs: leg.entered_inner_packs ?? null,
        cost_at_count: leg.cost_at_count ?? ci?.cost_at_count,
        pack_quantity_at_count: leg.pack_quantity_at_count,
        inner_pack_quantity_at_count: leg.inner_pack_quantity_at_count ?? null,
      };
      total += calculateCountItemValue(legCi, legItem, null, forceLiveData);
    }
    return total;
  }

  // Snapshot-wins guard — submitted counts are frozen forever, even if a caller
  // opts into live data. Mirror of src/utils/countItemValue.ts.
  const hasSnapshot = ci?.pack_quantity_at_count != null || ci?.cost_at_count != null;
  const useLive = forceLiveData && !hasSnapshot;

  const costPerCase = useLive
    ? Number(item?.cost_per_unit) || 0
    : (ci?.cost_at_count != null
        ? Number(ci.cost_at_count) || 0
        : Number(item?.cost_per_unit) || 0);
  if (costPerCase === 0) return 0;

  // Recipe items: cost_per_unit is the cost to make ONE BATCH that produces
  // recipe_yield_qty of recipe_yield_unit. Divide by yield to get cost per
  // counted unit. Convert via oz-bridge if count unit differs from yield unit.
  if (item?.is_recipe) {
    const qty = ci?.quantity != null
      ? Number(ci.quantity) || 0
      : (Number(ci?.entered_cases || 0) + Number(ci?.entered_units || 0) + Number(ci?.entered_inner_packs || 0));
    const yieldQty = Number(item?.recipe_yield_qty) || 0;
    if (yieldQty > 0) {
      const TO_OZ: Record<string, number> = { oz:1, lb:16, tsp:0.1667, tbsp:0.5, cup:8, cups:8, pt:16, qt:32, gal:128, g:0.03527, kg:35.274, ml:0.033814, cl:0.33814, l:33.814, ea:1 };
      const norm = (u: any) => {
        if (!u) return "";
        const c = String(u).trim().toLowerCase().replace(/\s+/g,"").replace(/_/g,"-");
        const map: Record<string,string> = { lbs:"lb", pound:"lb", pounds:"lb", gallon:"gal", gallons:"gal", quart:"qt", quarts:"qt", pint:"pt", pints:"pt", cup:"cups", liter:"l", liters:"l", each:"ea", count:"ea" };
        if (map[c]) return map[c];
        if (TO_OZ[c] != null) return c;
        return c;
      };
      const cu = norm(item?.unit);
      const yu = norm(item?.recipe_yield_unit);
      let qtyInYield: number | null = qty;
      if (cu && yu && cu !== yu) {
        const f = TO_OZ[cu]; const t = TO_OZ[yu];
        qtyInYield = (f != null && t != null) ? (qty * f) / t : null;
      }
      if (qtyInYield != null && Number.isFinite(qtyInYield)) {
        return qtyInYield * (costPerCase / yieldQty);
      }
    }
    return qty * costPerCase;
  }


  const enteredCasesNum = Number(ci?.entered_cases || 0);
  const enteredUnitsNum = Number(ci?.entered_units || 0);
  const enteredInnerPacksNum = Number(ci?.entered_inner_packs || 0);
  const quantityNum = Number(ci?.quantity || 0);

  const pipeline1PackQty = conversion
    ? Number(conversion.outer_qty) * Number(conversion.canonical_qty_per_inner ?? 1)
    : null;

  // Pack quantity wins over Pipeline 1 always — Pipeline 1 conversions
  // (item_conversions) are for cost-per-oz math, NOT for count quantity
  // reconstruction. Using them here breaks case-level counting for items
  // where pack_quantity = 1 is genuinely correct (e.g., olive oil sold by case).
  const packQtyRaw = useLive
    ? (item?.pack_quantity_override ?? item?.pack_quantity ?? pipeline1PackQty ?? 1)
    : (ci?.pack_quantity_at_count ?? item?.pack_quantity_override ?? item?.pack_quantity ?? pipeline1PackQty ?? 1);

  const packQty = Number(packQtyRaw);
  const safePackQty = Number.isFinite(packQty) && packQty > 0 ? packQty : 1;
  const innerPackQtyRaw = useLive
    ? (item?.inner_pack_quantity ?? null)
    : (ci?.inner_pack_quantity_at_count ?? item?.inner_pack_quantity ?? null);
  const innerPackQty = Number(innerPackQtyRaw);
  const safeInnerPackQty = Number.isFinite(innerPackQty) && innerPackQty > 0 ? innerPackQty : 0;
  const caseUnits = safeInnerPackQty > 0 ? safePackQty * safeInnerPackQty : safePackQty;

  const hasEntered = ci?.entered_cases != null || ci?.entered_units != null || ci?.entered_inner_packs != null;
  let value: number;
  if (hasEntered) {
    // Pan-inclusive: derive non-case units from quantity (which folds in pan units)
    // so Period/Review match Edit Count's pan-aware total.
    const caseValue = enteredCasesNum * costPerCase;
    const derivedNonCaseUnits = quantityNum - (enteredCasesNum * caseUnits);
    const fallbackNonCaseUnits = enteredUnitsNum + (enteredInnerPacksNum * safeInnerPackQty);
    const nonCaseUnits = quantityNum > 0 && derivedNonCaseUnits >= fallbackNonCaseUnits
      ? derivedNonCaseUnits
      : fallbackNonCaseUnits;
    const unitValue = (nonCaseUnits * costPerCase) / caseUnits;
    value = caseValue + unitValue;
  } else {
    value = quantityNum * (costPerCase / caseUnits);
  }

  if (!Number.isFinite(value) || value < 0) {
    console.warn("[calculateCountItemValue] Invalid result, returning 0", { ci, item, conversion, value });
    return 0;
  }
  return value;
}

function getTzOffset(tz: string): string {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" });
  const parts = formatter.formatToParts(now);
  const tzPart = parts.find(p => p.type === "timeZoneName");
  if (tzPart?.value) {
    const match = tzPart.value.match(/GMT([+-]\d+)/);
    if (match) {
      const hours = parseInt(match[1], 10);
      const sign = hours >= 0 ? "+" : "-";
      return `${sign}${String(Math.abs(hours)).padStart(2, "0")}:00`;
    }
  }
  return "-08:00";
}

// === STORE DATE / TIME HELPERS (Round 1: one number, one path) ===
// Business date + day windows come ONLY from public.business_date / public.business_day_window.
function addDays(d: string, n: number): string {
  const [y, m, dd] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, dd + n)).toISOString().slice(0, 10);
}
function datesBetween(a: string, b: string): string[] {
  const out: string[] = [];
  for (let d = a; d <= b && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
function tzOffsetMs(ms: number, tz: string): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - ms;
}
/** Store-local wall time (yyyy-MM-dd + HH:mm[:ss]) → UTC ms. */
function localToUtcMs(date: string, time: string, tz: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm, ss] = (time || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh || 0, mm || 0, ss || 0);
  let t = guess - tzOffsetMs(guess, tz);
  t = guess - tzOffsetMs(t, tz);
  return t;
}
function localHour(iso: string, tz: string): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date(iso)));
}
function localDate(iso: string, tz: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: tz });
}
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** "Fri 2026-10-02" — weekday for a yyyy-MM-dd date (calendar date, no time zone shift). */
function wd(d: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${WD[new Date(d + "T12:00:00Z").getUTCDay()]} ${d}` : d;
}
/** "Thu Oct 1, 8:04 PM" in the store's time zone. */
function localStamp(iso: string, tz: string): string {
  const dt = new Date(iso);
  if (isNaN(dt.getTime())) return iso;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).formatToParts(dt);
  const g = (t: string) => parts.find((x) => x.type === t)?.value || "";
  return `${g("weekday")} ${g("month")} ${g("day")}, ${g("hour")}:${g("minute")} ${g("dayPeriod")}`;
}
/** Every tool result: each UTC timestamp gets a store-local *_local twin, each date a *_weekday twin. The model never converts UTC. */
function addLocalTimes(result: string, tz: string): string {
  let parsed: any;
  try { parsed = JSON.parse(result); } catch { return result; }
  const walk = (v: any): any => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const out: any = {};
      for (const [k, val] of Object.entries(v)) {
        out[k] = walk(val);
        if (typeof val === "string") {
          if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(val) && !(`${k}_local` in v)) out[`${k}_local`] = localStamp(val, tz);
          else if (/^\d{4}-\d{2}-\d{2}$/.test(val) && !(`${k}_weekday` in v)) out[`${k}_weekday`] = WD[new Date(val + "T12:00:00Z").getUTCDay()];
        }
      }
      return out;
    }
    return v;
  };
  return JSON.stringify(walk(parsed));
}
type DayWindow = { start_at: string; end_at: string };
async function dayWindow(admin: any, locationId: string, date: string): Promise<DayWindow | null> {
  const { data, error } = await admin.rpc("business_day_window", { _location_id: locationId, _date: date });
  if (error) { console.error("business_day_window failed", error.message); return null; }
  const row = Array.isArray(data) ? data[0] : data;
  return row?.start_at && row?.end_at ? { start_at: row.start_at, end_at: row.end_at } : null;
}
/** Start of the first business day → end of the last business day. */
async function rangeWindow(admin: any, locationId: string, start: string, end: string): Promise<DayWindow | null> {
  const [a, b] = await Promise.all([dayWindow(admin, locationId, start), dayWindow(admin, locationId, end)]);
  return a && b ? { start_at: a.start_at, end_at: b.end_at } : null;
}
/** Per-date windows (capped at 120 days) so punches can be assigned to their business date. */
async function windowsFor(admin: any, locationId: string, start: string, end: string): Promise<Record<string, DayWindow>> {
  const dates = datesBetween(start, end).slice(0, 120);
  const ws = await Promise.all(dates.map((d) => dayWindow(admin, locationId, d)));
  const out: Record<string, DayWindow> = {};
  dates.forEach((d, i) => { if (ws[i]) out[d] = ws[i]!; });
  return out;
}
function businessDateOf(iso: string, windows: Record<string, DayWindow>, tz: string): string {
  const t = new Date(iso).getTime();
  for (const [d, w] of Object.entries(windows)) {
    if (t >= new Date(w.start_at).getTime() && t < new Date(w.end_at).getTime()) return d;
  }
  return localDate(iso, tz);
}

// === LABOR: ONLY public.get_store_labor (same function as the dashboard) ===
// Called with the SIGNED-IN user's client so the function's own role + store checks decide.
// Scheduling Manager ('blended'): no individual wages. Hours come from the same per-day row
// get_store_labor returns (_store_labor, via service role); cost = hours × store blended rate.
type BlendedLabor = { admin: any; rate: number; today: string } | null;
async function fetchStoreLaborRows(userClient: any, locationId: string, start: string, end: string, blended: BlendedLabor = null): Promise<{ rows: any[] | null; error: string | null }> {
  if (blended) {
    if (!locationId || start > end) return { rows: [], error: null };
    const dates = datesBetween(start, end).filter((d) => d <= blended.today).slice(0, 93);
    const res = await Promise.all(dates.map((d) => blended.admin.rpc("_store_labor", { _location_id: locationId, _date: d, _live: d === blended.today })));
    if (res.some((r: any) => r.error)) return { rows: null, error: "blended labor unavailable" };
    const rows = res.map((r: any, i: number) => {
      const row = Array.isArray(r.data) ? r.data[0] : r.data;
      if (!row) return null;
      const hours = Number(row.hours) || 0;
      const cost = Math.round(hours * blended.rate * 100) / 100;
      const net = row.net_sales == null ? null : Number(row.net_sales);
      return { location_id: locationId, date: dates[i], source: row.source, hours, cost, net_sales: net,
        labor_pct: net && net > 0 ? Math.round((cost / net) * 1000) / 10 : null, is_live: row.is_live, as_of: row.as_of };
    }).filter(Boolean);
    return { rows, error: null };
  }
  const windows: Array<[string, string]> = [];
  for (let cur = start; cur <= end; ) {
    const wEnd = addDays(cur, 89) < end ? addDays(cur, 89) : end;
    windows.push([cur, wEnd]);
    cur = addDays(wEnd, 1);
  }
  const res = await Promise.all(windows.map(([s, e]) => userClient.rpc("get_store_labor", { _location_ids: [locationId], _start: s, _end: e })));
  const bad = res.find((r: any) => r.error);
  if (bad) { console.error("get_store_labor failed", bad.error?.message); return { rows: null, error: bad.error?.message || "error" }; }
  return { rows: res.flatMap((r: any) => r.data || []), error: null };
}
const LABOR_UNAVAILABLE = { labor_unavailable: true, message: "Theo can't see labor for this store right now." };
/** One entry per business date; missing days get an explicit marker (never 0%). */
/** Labor goal per date ONLY from labor_goal_pct (store-goal Weekly Template). One call per weekday. */
async function fetchLaborGoals(userClient: any, locationId: string, start: string, end: string): Promise<Record<string, number | null>> {
  const out: Record<string, number | null> = {};
  const dates = datesBetween(start, end);
  const byDow: Record<number, string> = {};
  for (const d of dates) byDow[new Date(d + "T12:00:00Z").getUTCDay()] ??= d;
  const res: Record<number, number | null> = {};
  await Promise.all(Object.entries(byDow).map(async ([dow, d]) => {
    const { data, error } = await userClient.rpc("labor_goal_pct", { _location_id: locationId, _date: d });
    res[Number(dow)] = error || data == null ? null : Number(data);
  }));
  for (const d of dates) out[d] = res[new Date(d + "T12:00:00Z").getUTCDay()] ?? null;
  return out;
}
function laborByDay(rows: any[], start: string, end: string, goals: Record<string, number | null> = {}) {
  const map: Record<string, any> = {};
  for (const r of rows) map[String(r.date).slice(0, 10)] = r;
  return datesBetween(start, end).map((d) => {
    const r = map[d];
    if (!r || (Number(r.hours) <= 0 && Number(r.cost) <= 0)) {
      return { date: d, no_labor_data: true, message: "No labor data for this day — skip labor, never say 0% or give a grade." };
    }
    return {
      date: d,
      labor_hours: Number(r.hours),
      labor_cost: Number(r.cost),
      net_sales: r.net_sales == null ? null : Number(r.net_sales),
      labor_pct: r.labor_pct == null ? null : Number(r.labor_pct),
      labor_goal_pct: goals[d] ?? null,
      ...(r.labor_pct == null ? { labor_pct_note: "No sales for this day, so no labor %." } : {}),
      is_live: !!r.is_live,
      source: r.source,
    };
  });
}

// === CONTEXT SNAPSHOT CACHE ===
// In-memory cache keyed by locationId. Survives across warm invocations in the same Deno isolate.
// Fresh for 60s. From 60s to 5 min the entry is served at once (stale-while-revalidate) and a
// background rebuild replaces it, so the next asker gets fresh numbers. Older than 5 min -> rebuilt inline.
const snapshotCache = new Map<string, { data: string; expiry: number; staleUntil: number }>();
const SNAPSHOT_TTL_MS = 60_000; // fresh window
const SNAPSHOT_STALE_MS = 5 * 60_000; // serve-stale window (keep-warm cron runs every 5 min)
const snapshotRefreshing = new Set<string>();

async function buildAndStoreSnapshot(supabase: any, locationId: string, today: string, yesterday: string, tomorrow: string, weekStart: string): Promise<string> {
  const snapshot = await buildContextSnapshot(supabase, locationId, today, yesterday, tomorrow, weekStart);
  const now = Date.now();
  snapshotCache.set(`${locationId}:${today}`, { data: snapshot, expiry: now + SNAPSHOT_TTL_MS, staleUntil: now + SNAPSHOT_STALE_MS });
  return snapshot;
}

async function getCachedSnapshot(supabase: any, locationId: string, today: string, yesterday: string, tomorrow: string, weekStart: string): Promise<string> {
  const cacheKey = `${locationId}:${today}`;
  const cached = snapshotCache.get(cacheKey);
  const now = Date.now();
  if (cached && now < cached.expiry) {
    console.log(`[context-cache] HIT for ${locationId} (${Math.round((cached.expiry - now) / 1000)}s remaining)`);
    return cached.data;
  }
  if (cached && now < cached.staleUntil) {
    console.log(`[context-cache] STALE for ${locationId} — serving cached, refreshing in background`);
    if (!snapshotRefreshing.has(cacheKey)) {
      snapshotRefreshing.add(cacheKey);
      const p = buildAndStoreSnapshot(supabase, locationId, today, yesterday, tomorrow, weekStart)
        .catch((e) => console.error("[context-cache] background refresh failed:", e))
        .finally(() => snapshotRefreshing.delete(cacheKey));
      // @ts-ignore EdgeRuntime exists in the edge runtime
      if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(p);
    }
    return cached.data;
  }

  console.log(`[context-cache] MISS for ${locationId} — building fresh snapshot`);
  const snapshot = await buildAndStoreSnapshot(supabase, locationId, today, yesterday, tomorrow, weekStart);

  // Prune entries past the stale window (keep map clean)
  for (const [key, val] of snapshotCache) {
    if (Date.now() >= val.staleUntil) snapshotCache.delete(key);
  }

  return snapshot;
}

// === CONTEXT INJECTION: Build a daily snapshot to prepend to system prompt ===
// Goal/pace — mirrors SalesSummary.tsx exactly (resolveProjection goal; pace = max(pace_adjusted_projection, sales so far);
// status thresholds from getPaceStatus). Pace never falls back to the goal.
function rowGoal(r: any): number { return resolveGoal(r) ?? 0; }
function todayPaceOf(r: any, zone: string): number | null {
  return computePace({ ...r, nowInStoreTz: storeNow(zone) });
}
function paceStatus(actual: number, pace: number | null, goal: number) {
  const status = sharedPaceStatus(actual, pace, goal);
  return status ? { status: status === "onTrack" ? "on track" : status, pct: Math.round(pace / goal * 1000) / 10 } : null;
}
function money(n: number): string { return `$${Math.round(n).toLocaleString()}`; }

const SNAP_CAP = 25; // max lines per added section
function hm(t: string | null | undefined): string { return (t || "").slice(0, 5); }
function capList(title: string, items: string[]): string[] {
  if (!items.length) return [];
  const shown = items.slice(0, SNAP_CAP);
  const more = items.length > SNAP_CAP ? [`  …and ${items.length - SNAP_CAP} more (use a tool for the full list)`] : [];
  return [title, ...shown.map((s) => `  - ${s}`), ...more];
}

// Today's schedule names, checklists turned in today, and active tasks (shared cache; same reads the tools do).
async function todayDetailLines(supabase: any, locationId: string, today: string): Promise<string[]> {
  const win = await dayWindow(supabase, locationId, today);
  const [{ data: shifts }, subsRes, { data: tasks }, { data: tz }] = await Promise.all([
    supabase.from("scheduled_shifts")
      .select("start_time, end_time, is_time_off, user_id, schedules!inner(location_id, is_published), shift_templates(position, template_name)")
      .eq("schedules.location_id", locationId).eq("schedules.is_published", true)
      .eq("shift_date", today).not("user_id", "is", null).order("start_time"),
    win
      ? supabase.from("checklist_submissions").select("submitted_at, checklists(title)")
          .eq("location_id", locationId).gte("submitted_at", win.start_at).lte("submitted_at", win.end_at).order("submitted_at")
      : Promise.resolve({ data: null }),
    supabase.from("temporary_tasks").select("title, completed_at, is_recurring")
      .eq("location_id", locationId).eq("is_active", true)
      .or("starts_at.is.null,starts_at.lte." + new Date().toISOString()) // scheduled quick tasks stay hidden until their start
      .order("created_at", { ascending: false }).limit(50),
    supabase.from("location_settings").select("timezone").eq("location_id", locationId).maybeSingle(),
  ]);
  const zone = tz?.timezone || "America/Los_Angeles";
  const ids = [...new Set((shifts || []).map((s: any) => s.user_id))];
  const { data: profs } = ids.length ? await supabase.from("profiles").select("id, full_name").in("id", ids) : { data: [] };
  const nm: Record<string, string> = Object.fromEntries((profs || []).map((p: any) => [p.id, p.full_name]));
  const out: string[] = [];
  out.push(...capList("Today's schedule (published; name, position, start-end):", (shifts || []).filter((s: any) => !s.is_time_off).map((s: any) =>
    `${nm[s.user_id] || "Unknown"}, ${s.shift_templates?.position || s.shift_templates?.template_name || "no position"}, ${hm(s.start_time)}-${hm(s.end_time)}`)));
  if (subsRes?.data) {
    const subs = subsRes.data as any[];
    out.push(subs.length
      ? capList(`Checklists turned in today (${subs.length}):`, subs.map((s) => `${s.checklists?.title || "Checklist"} at ${new Date(s.submitted_at).toLocaleTimeString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" })}`)).join("\n")
      : "Checklists turned in today: none yet (for which lists are due or overdue, use query_checklists / the app).");
  }
  const tk = (tasks || []) as any[];
  if (tk.length) {
    const done = tk.filter((t) => !t.is_recurring && t.completed_at).length;
    const oneOff = tk.filter((t) => !t.is_recurring).length;
    out.push(...capList(`Active tasks (${tk.length}; one-off done ${done}/${oneOff}):`, tk.map((t) =>
      `${t.title} — ${t.is_recurring ? "recurring (today's progress: use query_tasks)" : t.completed_at ? "done" : "open"}`)));
  }
  return out;
}

// Per-request "on the clock right now" lines (NOT cached; changes minute to minute).
// Who is clocked in comes only from _shared/onClock.ts.
async function buildOnClockLines(admin: any, locationId: string, today: string): Promise<string> {
  if (!locationId) return "";
  try {
    const ids = await clockedInUserIds(admin, locationId);
    if (!ids.length) return "On the clock right now: nobody.";
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const [{ data: profs }, { data: ins }, { data: shifts }, { data: tz }] = await Promise.all([
      admin.from("profiles").select("id, full_name").in("id", ids),
      admin.from("time_punches").select("user_id, punch_time").eq("location_id", locationId).eq("punch_type", "clock_in").in("user_id", ids).gte("punch_time", since),
      admin.from("scheduled_shifts").select("user_id, shift_templates(position, template_name), schedules!inner(location_id, is_published)")
        .eq("schedules.location_id", locationId).eq("schedules.is_published", true).eq("shift_date", today).in("user_id", ids),
      admin.from("location_settings").select("timezone").eq("location_id", locationId).maybeSingle(),
    ]);
    const zone = tz?.timezone || "America/Los_Angeles";
    const nm: Record<string, string> = Object.fromEntries((profs || []).map((p: any) => [p.id, p.full_name]));
    const lastIn: Record<string, string> = {};
    for (const p of ins || []) if (!lastIn[p.user_id] || p.punch_time > lastIn[p.user_id]) lastIn[p.user_id] = p.punch_time;
    const pos: Record<string, string> = {};
    for (const s of shifts || []) pos[s.user_id] ||= s.shift_templates?.position || s.shift_templates?.template_name || "";
    return capList(`On the clock right now (${ids.length}; name, position, in since):`, ids.map((id) =>
      `${nm[id] || "Unknown"}, ${pos[id] || "no scheduled position"}${lastIn[id] ? `, in since ${new Date(lastIn[id]).toLocaleTimeString("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" })}` : ""}`)).join("\n");
  } catch (e) {
    console.error("on-clock lines error:", e);
    return "";
  }
}

async function buildContextSnapshot(supabase: any, locationId: string, today: string, yesterday: string, tomorrow: string, weekStart: string): Promise<string> {
  try {
    // Calculate end of week (Sunday) from weekStart (Monday)
    const weekEnd = addDays(weekStart, 6);

    // Labor is NOT in this cached snapshot — it is fetched per request with the
    // asking user's permissions (see buildLaborLines) so one person's labor never
    // reaches someone who would have been refused.
    const dayOfWeek = DateTime.fromFormat(today, 'yyyy-MM-dd', { zone: 'UTC' }).weekday % 7;
    // All independent reads run together; sales include the full month and prior month.
    const [
      salesSnapshot,
      { data: scheduleRows },
      { data: tomorrowSchedule },
      { data: tipsRow },
      { data: hoursRow },
      { data: pendingPto },
      todayDetail,
    ] = await Promise.all([
      readSalesPeriods(supabase, locationId, today),
      // Today's schedule count
      supabase
        .from("scheduled_shifts")
        .select("id, schedules!inner(location_id)")
        .eq("schedules.location_id", locationId)
        .eq("schedules.is_published", true)
        .eq("shift_date", today)
        .not("user_id", "is", null),
      // Tomorrow's schedule count
      supabase
        .from("scheduled_shifts")
        .select("id, schedules!inner(location_id)")
        .eq("schedules.location_id", locationId)
        .eq("schedules.is_published", true)
        .eq("shift_date", tomorrow)
        .not("user_id", "is", null),
      // Today's tips
      supabase
        .from("daily_tips")
        .select("total_cc_tips, total_cash_tips")
        .eq("location_id", locationId)
        .eq("tip_date", today)
        .maybeSingle(),
      // Location hours for today
      supabase
        .from("location_hours")
        .select("open_time, close_time, is_closed")
        .eq("location_id", locationId)
        .eq("day_of_week", dayOfWeek)
        .maybeSingle(),
      // Pending time-off requests
      supabase
        .from("availability_requests")
        .select("id")
        .eq("location_id", locationId)
        .eq("status", "pending"),
      // Today's detail (schedule names, checklists done, open tasks); best effort, never breaks the snapshot.
      todayDetailLines(supabase, locationId, today).catch((e) => { console.error("today detail error:", e); return [] as string[]; }),
    ]);

    const salesRows = salesSnapshot.rows;
    const lines: string[] = ["📊 LIVE CONTEXT SNAPSHOT (auto-injected, do NOT repeat raw numbers — use them to answer naturally):", salesPeriodLines(salesSnapshot)];
    const td = salesRows.find((r: any) => r.sale_date === today);
    if (td) {
      const rawMix = Array.isArray(td.product_mix) ? td.product_mix : [];
      const mix = rawMix.map((i: any) => ({ name: String(i.name ?? i.itemName ?? i.item_name ?? 'Item'), quantity: Number(i.quantity ?? i.qty ?? 0) || 0, sales: Number(i.sales ?? i.netSales ?? i.gross ?? 0) || 0, category: String(i.category ?? i.group ?? i.itemGroup ?? 'Uncategorized') })).filter((i: any) => i.quantity > 0 || i.sales > 0).sort((a: any, b: any) => b.sales - a.sales).slice(0, 20);
      lines.push(`Today's Top 20 Products by Sales: ${JSON.stringify(mix)}`);
      const hourly = dashboardHourly(Array.isArray(td.hourly_data) ? td.hourly_data : [], resolveGoal(td) ?? 0,
        Number(td.override_projection) > 0, hoursRow?.open_time, hoursRow?.close_time);
      lines.push(`Today's hourly actual / projected sales (dashboard chart): ${JSON.stringify(hourly)}`);
      const totalHourly = hourly.reduce((s: number, h: any) => s + (Number(h.sales) || 0), 0);
      lines.push(`Estimated pizzas per hour: ${JSON.stringify(hourly.map((h: any) => ({ hour: h.hour, pizzas: totalHourly > 0 && Number(td.pizza_count) > 0 ? Math.round((Number(h.sales) || 0) / totalHourly * Number(td.pizza_count) * 10) / 10 : 0 })))}`);
    }

    // Yesterday
    const yd = (salesRows || []).find((r: any) => r.sale_date === yesterday);
    if (yd) {
      const goal = rowGoal(yd);
      const vs = goal > 0 ? ((yd.net_sales / goal - 1) * 100).toFixed(1) : "N/A";
      lines.push(`Yesterday (${wd(yesterday)}): Net Sales $${(yd.net_sales || 0).toLocaleString()} | Goal $${goal.toLocaleString()} (${Number(vs) >= 0 ? '+' : ''}${vs}%) | Guests: ${yd.guest_count || 0}`);
    }

    // Tomorrow
    const tm = (salesRows || []).find((r: any) => r.sale_date === tomorrow);
    if (tm) {
      const goal = rowGoal(tm);
      // SANITY CHECK: flag if projection seems absurdly low
      const flagged = goal > 0 && goal < 500 ? " ⚠️ THIS PROJECTION LOOKS SUSPICIOUSLY LOW — it may be a stale override or data error. Tell the user the number seems off and suggest they check/update the projection." : "";
      lines.push(`Tomorrow (${wd(tomorrow)}): Projected $${goal.toLocaleString()}${flagged}`);
    }

    // Remaining week projections (days after today through Sunday)
    const futureDays = (salesRows || []).filter((r: any) => r.sale_date > today && r.sale_date <= weekEnd);
    if (futureDays.length > 0) {
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const futureLines = futureDays.map((r: any) => {
        const dayName = dayNames[new Date(r.sale_date + "T12:00:00Z").getUTCDay()];
        const proj = rowGoal(r);
        return `${dayName} ${r.sale_date}: $${proj.toLocaleString()}`;
      });
      lines.push(`Remaining Week Projections: ${futureLines.join(" | ")}`);
      const totalRemaining = futureDays.reduce((s: number, r: any) => s + rowGoal(r), 0);
      const fullWeekProj = salesSnapshot.periods.week.goal;
      lines.push(`Full Week Projection: $${fullWeekProj.toLocaleString()} (Remaining: $${totalRemaining.toLocaleString()})`);
    }

    // Tips
    if (tipsRow) {
      lines.push(`Today's Tips: CC $${tipsRow.total_cc_tips?.toLocaleString() || 0} | Cash $${tipsRow.total_cash_tips?.toLocaleString() || 0}`);
    }

    // Schedule
    lines.push(`Scheduled Today (published schedule only): ${scheduleRows?.length || 0} shifts | Tomorrow: ${tomorrowSchedule?.length || 0} shifts`);

    // Hours
    if (hoursRow) {
      lines.push(`Store Hours Today: ${hoursRow.is_closed ? 'CLOSED' : `${hoursRow.open_time} - ${hoursRow.close_time}`}`);
    }

    // Pending PTO
    if (pendingPto && pendingPto.length > 0) {
      lines.push(`Pending Time-Off Requests: ${pendingPto.length}`);
    }

    lines.push(...todayDetail);

    return lines.join("\n");
  } catch (e) {
    console.error("Context snapshot error:", e);
    return "⚠️ Context snapshot unavailable — use tools to fetch data.";
  }
}

// Per-request labor lines for the snapshot (NOT cached; uses the asking user's permissions).
async function buildLaborLines(userClient: any, locationId: string, yesterday: string, today: string, blended: BlendedLabor = null): Promise<string> {
  if (!locationId) return "";
  const { data: tz } = await userClient.from("location_settings").select("timezone").eq("location_id", locationId).maybeSingle();
  const zone = tz?.timezone || "America/Los_Angeles";
  const bounds = periodBounds(today, zone);
  const start = [bounds.monthStart, bounds.weekStart, yesterday].sort()[0];
  const end = [bounds.monthEnd, bounds.weekEnd].sort().pop();
  const [{ rows, error }, sales, goals] = await Promise.all([
    fetchStoreLaborRows(userClient, locationId, start, end, blended),
    userClient.from("sales_cache").select("sale_date, net_sales").eq("location_id", locationId).gte("sale_date", start).lte("sale_date", end),
    fetchLaborGoals(userClient, locationId, yesterday, today),
  ]);
  if (error || !rows) return "Labor: Theo can't see labor for this store right now.";
  const daily = laborByDay(rows, yesterday, today, goals).map((d: any) => {
    const label = d.date === today ? `Labor today so far (${d.date})` : `Labor yesterday (${d.date})`;
    if (d.no_labor_data) return `${label}: no labor data yet — skip labor, never say 0% or a grade.`;
    return `${label}: $${Math.round(d.labor_cost).toLocaleString()} | ${d.labor_hours.toFixed(1)} hrs | ${d.labor_pct == null ? "labor % n/a (no sales)" : `${d.labor_pct.toFixed(1)}%${d.labor_goal_pct != null ? ` vs goal ${d.labor_goal_pct}%` : ""}`}${d.is_live ? " (live)" : ""}`;
  });
  for (const [label, a, z] of [["Week", bounds.weekStart, bounds.weekEnd], ["Month", bounds.monthStart, bounds.monthEnd]]) {
    const periodRows = rows.filter((r: any) => r.date >= a && r.date <= z);
    const sold = sales.error ? null : (sales.data || []).filter((r: any) => r.sale_date >= a && r.sale_date <= z).reduce((s: number, r: any) => s + (Number(r.net_sales) || 0), 0);
    const labor = laborTotals(periodRows, sold ?? 0);
    daily.push(`${label} labor (asking user's access only): ${labor ? JSON.stringify(labor) : 'unavailable — never substitute zero'}`);
  }
  daily.push(`Daily chart labor (asking user's access only): ${JSON.stringify(rows.map((r: any) => {
    const sold = sales.error ? null : (sales.data || []).find((s: any) => s.sale_date === r.date)?.net_sales;
    return { date: r.date, ...laborTotals([r], sold == null ? 0 : Number(sold)) };
  }))}`);
  return daily.join("\n");
}

// Tool definitions for the AI model
const tools = [
  {
    type: "function",
    function: {
      name: "query_sales",
      description: "Query sales data including net sales, guest count, pizza count, avg ticket, projections, and product mix (menu items sold with quantities). Use for questions about revenue, sales performance, items sold, product mix, and comparisons between dates.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          start_date: { type: "string", description: "Start date YYYY-MM-DD" },
          end_date: { type: "string", description: "End date YYYY-MM-DD (defaults to start_date if omitted)" },
          include_product_mix: { type: "boolean", description: "Include item-level sales breakdown (product mix)" },
          include_hourly: { type: "boolean", description: "Include hourly sales breakdown" },
          period: { type: "string", enum: ["day", "week", "month"], description: "Dashboard period totals for the period containing start_date, including full goal/pace, LY, prior period, payments and authorized labor." },
        },
        required: ["location_id", "start_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_labor",
      description: "Query labor data: labor cost, hours, overtime, employee breakdown. Also queries individual time punches (clock in/out times) for specific employees or all staff on a date. Use for labor cost/hours and who clocked in/out. NOT for lateness — any late, tardy or on-time question goes to query_punch_patterns.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          start_date: { type: "string", description: "Start date YYYY-MM-DD" },
          end_date: { type: "string", description: "End date YYYY-MM-DD" },
          employee_name: { type: "string", description: "Filter by employee name (partial match)" },
          include_punches: { type: "boolean", description: "Include individual clock in/out punch records" },
        },
        required: ["location_id", "start_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_schedule",
      description: "Query scheduled shifts for a location on specific dates. Shows who is scheduled, shift times, positions, and coverage. Use for 'who was the opener', 'who is working today', shift coverage questions.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          start_date: { type: "string", description: "Start date YYYY-MM-DD" },
          end_date: { type: "string", description: "End date YYYY-MM-DD" },
          employee_name: { type: "string", description: "Filter by employee name (partial match)" },
        },
        required: ["location_id", "start_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_checklists",
      description: "Query checklist completion data. ALWAYS returns full item-level responses (questions, answers, temperatures, who completed each item). Use for ANY checklist question: 'who temped the tomatoes', 'what time did they flip the line', 'was the shift change checklist done', 'what was the walk-in temp'. Use checklist_title to find the right checklist and item_keyword to find specific items within it.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          date: { type: "string", description: "Date YYYY-MM-DD" },
          checklist_title: { type: "string", description: "Filter by checklist title (partial match, e.g. 'AM Line', 'shift change', 'opening', 'closing'). ALWAYS set this when the user mentions a checklist name." },
          item_keyword: { type: "string", description: "Filter items by keyword in the question text (e.g. 'tomato', 'walk-in', 'flip', 'temp'). Set this when asking about a specific item." },
        },
        required: ["location_id", "date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_tasks",
      description: "Query tasks (quick tasks, recurring tasks, alarm tasks) and their subtasks/completions. Use for questions about task status, what's incomplete, who completed what, task details.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          task_title: { type: "string", description: "Filter by task title (partial match)" },
          include_subtasks: { type: "boolean", description: "Include subtask details and completion status. Default true." },
          active_only: { type: "boolean", description: "Only show active tasks. Default true." },
          date: { type: "string", description: "Date for checking completions YYYY-MM-DD (defaults to today)" },
        },
        required: ["location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_logbook",
      description: "Query logbook entries (Safe Count, Drawer Count, Pass Down, Incident Report, Maintenance Request, and any custom categories). Returns full details including JSON data for financial entries (denomination counts, totals, variance, deposit amounts). Use for questions about drawer counts, safe counts, deposits, pass downs, incidents, maintenance, or any logbook category.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          date: { type: "string", description: "Date YYYY-MM-DD" },
          category_name: { type: "string", description: "Filter by category name (partial match, e.g. 'safe', 'drawer', 'pass down', 'incident', 'maintenance')" },
          entry_keyword: { type: "string", description: "Filter entries by keyword in title or value text" },
        },
        required: ["location_id", "date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_labor_intelligence",
      description: "Query AI-generated labor intelligence reports with grades (A-F), findings, and staffing suggestions. Use for questions about labor efficiency, labor grade, overstaffing, understaffing, or scheduling optimization insights. IMPORTANT: Reports are generated nightly for the PREVIOUS day — never request today's date. Omit the `date` param to get the most recent reports (best for 'this week', 'lately', or improvement questions). Only pass `date` if the user names a specific past day.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          date: { type: "string", description: "Date YYYY-MM-DD (defaults to most recent report)" },
        },
        required: ["location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_inventory",
      description: "Query inventory count data AND calculate food cost (COGS). Use for ANY question about food cost, COGS percentage, inventory value, what items were counted, stock on hand, or period comparisons. Set calculate_cogs=true when the user asks about food cost, COGS, or food cost percentage — this computes: Beginning Inventory + Purchases - Ending Inventory = Usage, then Usage / Net Sales = COGS%.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          period_end_date: { type: "string", description: "Period end date YYYY-MM-DD to find a specific count period" },
          status: { type: "string", description: "Filter by status: 'completed', 'in_progress', 'upcoming'" },
          item_keyword: { type: "string", description: "Filter items by name keyword (e.g. 'chicken', 'cheese', 'lettuce')" },
          include_items: { type: "boolean", description: "Include item-level detail (quantities, costs, variance). Default false for summary, true when asking about specific items." },
          calculate_cogs: { type: "boolean", description: "Calculate COGS/food cost for the most recent completed weekly period. Set true when user asks about food cost, COGS %, or cost of goods sold." },
        },
        required: ["location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_catering",
      description: "Query catering orders with customer name, pickup date/time, items, headcount, status, total price, notes. Use for questions about catering orders, upcoming pickups, order details, or catering revenue.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          start_date: { type: "string", description: "Start of date range YYYY-MM-DD" },
          end_date: { type: "string", description: "End of date range YYYY-MM-DD" },
          status: { type: "string", description: "Filter by status: 'pending', 'completed', 'cancelled'" },
          customer_name: { type: "string", description: "Filter by customer name (partial match)" },
        },
        required: ["location_id", "start_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_availability",
      description: "Query time-off and availability requests. Shows who requested off, dates, status (pending/approved/denied), type (time_off/availability_change), and reviewer info. Use for questions about who has time off, pending requests, coverage gaps, or upcoming absences.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          start_date: { type: "string", description: "Start of date range YYYY-MM-DD" },
          end_date: { type: "string", description: "End of date range YYYY-MM-DD" },
          status: { type: "string", description: "Filter by status: 'pending', 'approved', 'denied'" },
          employee_name: { type: "string", description: "Filter by employee name (partial match)" },
        },
        required: ["location_id"],
      },
    },
  },
  // === NEW TOOLS ===
  {
    type: "function",
    function: {
      name: "query_tips",
      description: "Query daily tip data (credit card tips and cash tips) for a date range. Use for questions about tips, tip trends, tip totals.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          start_date: { type: "string", description: "Start date YYYY-MM-DD" },
          end_date: { type: "string", description: "End date YYYY-MM-DD" },
        },
        required: ["location_id", "start_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_certifications",
      description: "Query employee certifications (food handler, ServSafe, etc.) including expiration dates and approval status. Use status 'expired' or check is_expired for 'is anyone's food handler card expired'; results include missing cards. Use for 'whose cert is expiring', 'who has food handler', compliance questions.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location (used to filter employees at this location)" },
          cert_type: { type: "string", description: "Filter by certification type (partial match)" },
          status: { type: "string", description: "Filter: 'pending', 'approved', or 'expired' (date-based: expiration_date before the store-local today, not the status column)" },
          expiring_within_days: { type: "number", description: "Find certs expiring within this many days" },
          include_missing: { type: "boolean", description: "Also return employees at this location with no certification matching cert_type. Defaults to true when cert_type is given." },
        },
        required: ["location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_shift_marketplace",
      description: "Query shift offers (shift marketplace / shift swap requests). Shows who posted, who claimed or picked up, and the shift date/time. Dates filter on the shift date. Use for shift swap, marketplace and 'who picked up shifts' questions.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          start_date: { type: "string", description: "Start date YYYY-MM-DD" },
          end_date: { type: "string", description: "End date YYYY-MM-DD" },
          status: { type: "string", description: "Filter: 'available' (posted, nobody claimed), 'claimed' (awaiting manager approval), 'approved' (picked up and reassigned)" },
        },
        required: ["location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_store_hours",
      description: "Query location operating hours for each day of the week. Use for questions about when the store opens/closes, business hours.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
        },
        required: ["location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_employee_notes",
      description: "Query employee notes/write-ups. Use for questions about employee history, notes, write-ups, disciplinary records.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location (to filter employees)" },
          employee_name: { type: "string", description: "Filter by employee name (partial match)" },
        },
        required: ["location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_ovation_reviews",
      description: "Query OvationUp guest reviews and feedback scores for this location. Returns recent reviews with ratings, customer names, feedback text, and whether the review was responded to. Returns a ready summary object (window_start, window_end, review_count, average_rating) for exactly the window asked — quote it, never recount. Use for questions about guest reviews, customer feedback, Ovation scores, review trends, or guest satisfaction. When a review mentions an employee by name, cross-reference with team members at the location and tag matches with [[employee:Full Name]].",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "UUID of the location" },
          start_date: { type: "string", description: "Window start YYYY-MM-DD (store date). For 'this week' use this week's Monday." },
          end_date: { type: "string", description: "Window end YYYY-MM-DD (defaults to today)" },
          days: { type: "number", description: "Used only when start_date is not given: number of days back including today (default 7)" },
          min_rating: { type: "number", description: "Filter reviews with rating >= this value" },
          max_rating: { type: "number", description: "Filter reviews with rating <= this value" },
          search_keyword: { type: "string", description: "Search feedback text for a keyword" },
        },
        required: ["location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "fetch_resource_content",
      description: "Fetch and extract the full content of an OPUS training resource (PDF/document). Use this when the user selects a specific resource from the search results list and wants to see its full content. This downloads the actual document and extracts text from it.",
      parameters: {
        type: "object",
        properties: {
          resource_name: { type: "string", description: "The exact title of the OPUS resource to extract content from" },
          location_id: { type: "string", description: "UUID of the location" },
        },
        required: ["resource_name", "location_id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_my_chats",
      description: "Search the user's own chat conversations (DMs, group chats, announcements) for messages matching a keyword or from a specific person. Only returns chats the current user is a member of. Use for questions like 'what did someone say in chat', 'find the message about X', 'what was discussed about Y'.",
      parameters: {
        type: "object",
        properties: {
          search_keyword: { type: "string", description: "Keyword to search in message content (partial match)" },
          sender_name: { type: "string", description: "Filter messages by sender's name (partial match)" },
          chat_title: { type: "string", description: "Filter by chat/group name (partial match)" },
          days_back: { type: "number", description: "How many days back to search (default 14, max 90)" },
          limit: { type: "number", description: "Max messages to return (default 20, max 50)" },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_callout_patterns",
      description: "Detect callouts (scheduled but didn't show), find replacement workers, and calculate dollar impact. Use for questions about who missed shifts, who covered them, repeat no-show offenders, attendance reliability, and the cost of absenteeism. Cross-references published schedule against actual punches and approved time-off requests.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "Location UUID" },
          start_date: { type: "string", description: "ISO date YYYY-MM-DD" },
          end_date: { type: "string", description: "ISO date YYYY-MM-DD (defaults to start_date)" },
          employee_name: { type: "string", description: "Optional partial name filter" },
        },
        required: ["location_id", "start_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_punch_patterns",
      description: "USE FOR ANY 'late', 'tardy' or 'on time' question. Returns, per person per day, scheduled start, first clock-in, minutes late and a ready late: true/false flag (7-minute grace applied), plus late_count. Also analyzes scheduled-vs-actual punch behavior over time. Detects employees who clock in early, clock out late, work without being scheduled, or get auto-punched out (forgot to clock out). Calculates 'stolen' labor minutes and dollar impact. Use for time theft, punch abuse, payroll integrity, and attendance discipline questions.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "Location UUID" },
          start_date: { type: "string", description: "ISO date YYYY-MM-DD" },
          end_date: { type: "string", description: "ISO date YYYY-MM-DD (defaults to start_date)" },
          pattern_type: { type: "string", enum: ["early_in", "late_out", "no_schedule", "auto_punch", "all"], description: "Filter to a single pattern (default 'all')" },
          employee_name: { type: "string", description: "Optional partial name filter" },
          threshold_minutes: { type: "number", description: "Minimum variance in minutes to count as a pattern (default 7)" },
        },
        required: ["location_id", "start_date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "query_crew_performance",
      description: "Identify which crew compositions (groups of employees working together) drive the best — or worst — operational outcomes. Correlates who was clocked in during a shift block (AM/PM) with sales, labor %, SPLH, and checklist completion over a date range. Use for cross-domain questions like 'which team crushes Saturday nights', 'who works best together', 'which crew runs the cleanest shift'.",
      parameters: {
        type: "object",
        properties: {
          location_id: { type: "string", description: "Location UUID" },
          start_date: { type: "string", description: "ISO date YYYY-MM-DD" },
          end_date: { type: "string", description: "ISO date YYYY-MM-DD" },
          shift_block: { type: "string", enum: ["am", "pm", "all"], description: "AM = before 14:00, PM = 14:00 onward (default 'all')" },
          min_occurrences: { type: "number", description: "Only include crews that worked together this many times (default 2)" },
          day_of_week: { type: "number", description: "Optional: filter to a single day of week (0=Sun..6=Sat)" },
        },
        required: ["location_id", "start_date", "end_date"],
      },
    },
  },
];

// TEMPORARY (bake-off actions dry-run only): never offered on normal requests, writes nothing.
const PROPOSE_ACTION_TOOL = {
  type: "function",
  function: {
    name: "propose_action",
    description: "Propose an action for the manager to confirm. Only call after resolving people and shifts with the read tools (use employee_id from query_schedule). If anything needed is missing (e.g. shift times), ask instead of proposing. Only these four actions exist.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create_task", "create_shift", "swap_shifts", "create_checklist"] },
        employees: { type: "array", items: { type: "object", properties: { employee_id: { type: "string" }, name: { type: "string" } } }, description: "People involved (one for create_shift, two for swap_shifts)" },
        date: { type: "string", description: "Calendar date YYYY-MM-DD" },
        start_time: { type: "string", description: "HH:MM 24h" },
        end_time: { type: "string", description: "HH:MM 24h" },
        task_title: { type: "string" },
        due_time: { type: "string", description: "HH:MM 24h" },
        checklist_title: { type: "string" },
        lock_time: { type: "string", description: "HH:MM 24h" },
        items: { type: "array", items: { type: "object", properties: { label: { type: "string" }, input_type: { type: "string", description: "e.g. photo_temperature, checkbox, text, number" } } } },
        shifts: { type: "array", items: { type: "object", properties: { employee_id: { type: "string" }, date: { type: "string" }, start_time: { type: "string" }, end_time: { type: "string" } } }, description: "For swap_shifts: the two current shifts being swapped" },
      },
      required: ["action"],
    },
  },
};

// query_inventory is parked (not offered to the model) — see THEO_INVENTORY.md. Code kept for later.
const THEO_TOOLS = [...tools.filter((t: any) => t.function?.name !== "query_inventory"), QUERY_TASK_HISTORY_TOOL, QUERY_CHECKLIST_ITEMS_TOOL, COMPARE_METRICS_TOOL];
// Build 6A: without the messages switch (below manager, no store access, bake-off), Theo reads no chats.
const NO_CHAT_TOOLS = THEO_TOOLS.filter((t: any) => t.function?.name !== "query_my_chats");

// ---- THEO HANDS: real proposals for the voice screen and the typed chat (never the bake-off). Never writes. ----
const TASK_ROLES: Record<string, string> = {
  team_member: "Team Member", shift_manager_in_training: "Shift Manager in Training", shift_manager: "Shift Manager",
  manager: "Manager", admin: "Admin", org_admin: "Org Admin", brand_admin: "Brand Admin",
};
const TASK_DURATIONS = ["1h", "3h", "1d", "3d", "1w", "1m", "none"];
const FIND_CREW_TOOL = {
  type: "function",
  function: {
    name: "find_crew",
    description: "Look up ACTIVE crew members at this store by name (first name, nickname or full name). Returns every match with employee_id. Always use this to resolve a person before proposing a task for them. Several people at once: pass names (or 'Maria and Jo' in name); results come back per name in by_name. A 'did_you_mean' entry is a spelling guess: ask the manager to confirm it before using it.",
    parameters: { type: "object", properties: { name: { type: "string" }, names: { type: "array", items: { type: "string" }, description: "Optional: several names to look up at once" } }, required: ["name"] },
  },
};
const PROPOSE_TASK_TOOL = {
  type: "function",
  function: {
    name: "propose_action",
    description: "Show the manager a PREVIEW of a change: create_task (a standard quick task) or cover_shift (give one shift to another person). Saves nothing — only the manager's tap on Create task saves it. Call only when you have a title AND at least one person (employee_id from find_crew) or role. Also call it again with the full revised task when the manager changes a preview that is on screen.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create_task", "cover_shift"] },
        shift_id: { type: "string", description: "cover_shift only: shift_id from find_shifts" },
        replacement_employee_id: { type: "string", description: "cover_shift only: employee_id (from find_crew) of the person taking the shift" },
        title: { type: "string", description: "Short task title. Keep any time the manager said and write it with AM/PM, e.g. 'by 3' becomes 'Wipe down the patio tables by 3 PM'." },
        employee_ids: { type: "array", items: { type: "string" }, description: "employee_id values from find_crew" },
        roles: { type: "array", items: { type: "string", enum: Object.keys(TASK_ROLES) }, description: "Only roles the manager named out loud (e.g. 'the shift managers'). Never use team_member for 'everyone', 'all', 'the crew' or 'the team' — for those, do not call this tool; ask who it's for." },
        duration: { type: "string", enum: TASK_DURATIONS, description: "How long it stays up: 1h, 3h, 1d, 3d, 1w, 1m, none (= Until Complete, the default)" },
      },
      required: ["action"],
    },
  },
};
// Task-only version for people who have create_task but not cover_shift.
const PROPOSE_TASK_ONLY_TOOL = {
  type: "function",
  function: {
    name: "propose_action",
    description: "Show the manager a PREVIEW of a standard quick task. Saves nothing — only the manager's tap on Create task saves it. Call only when you have a title AND at least one person (employee_id from find_crew) or role. Also call it again with the full revised task when the manager changes a preview that is on screen.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create_task"] },
        title: PROPOSE_TASK_TOOL.function.parameters.properties.title,
        employee_ids: PROPOSE_TASK_TOOL.function.parameters.properties.employee_ids,
        roles: PROPOSE_TASK_TOOL.function.parameters.properties.roles,
        duration: PROPOSE_TASK_TOOL.function.parameters.properties.duration,
      },
      required: ["action"],
    },
  },
};
const FIND_SHIFTS_TOOL = {
  type: "function",
  function: {
    name: "find_shifts",
    description: "Cover, delete, swap or change the hours of a shift, step 1. With a name: that person's shifts on the date. With no name (cover/delete only): the store's remaining shifts today, shown on screen to tap. Returns status, shift_id(s) and a 'next' instruction to follow exactly.",
    parameters: { type: "object", properties: { name: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD; omit for today (cover/delete only — swap and change need the day the manager said)" }, purpose: { type: "string", enum: ["cover", "delete", "swap", "change"], description: "cover (default), delete, swap or change" }, time: { type: "string", description: "HH:MM 24h start of the shift, only when the manager said which shift by its time (\"the 12 to 4 one\")" } } },
  },
};
// Build 3: the schedule-change proposal tool (voice and chat). Enum is limited per person at request time.
const proposeScheduleTool = (acts: { cover_shift: boolean; add_shift: boolean; delete_shift: boolean; swap_shift: boolean; change_shift: boolean; create_event: boolean }) => ({
  type: "function",
  function: {
    name: "propose_action",
    description: `Show the manager a PREVIEW of a change. Saves nothing — only the manager's tap saves it. create_task: a standard quick task (needs a title AND at least one person or role). cover_shift: give one shift to another person. add_shift: add one shift for one person (needs employee_id, date, hours; template_id 'none' for from scratch; omit template_id to show the template list). delete_shift: remove one shift (shift_id from find_shifts purpose delete). swap_shift: two people trade shifts (shift_id and other_shift_id, each from find_shifts purpose swap). change_shift: new start and/or end for one shift (shift_id from find_shifts purpose change; send only the end(s) the manager said).${acts.create_event ? " create_event: one schedule event (event_name, a date for one-time OR days for recurring, start_time; optional end_time, category, notes, daily_task, meeting, tag_roles)." : ""} Also call it again with the full revised change when the manager changes a preview that is on screen.`,
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create_task", ...(acts.cover_shift ? ["cover_shift"] : []), ...(acts.add_shift ? ["add_shift"] : []), ...(acts.delete_shift ? ["delete_shift"] : []), ...(acts.swap_shift ? ["swap_shift"] : []), ...(acts.change_shift ? ["change_shift"] : []), ...(acts.create_event ? ["create_event"] : [])] },
        shift_id: { type: "string", description: "cover_shift / delete_shift / swap_shift / change_shift: shift_id from find_shifts" },
        other_shift_id: { type: "string", description: "swap_shift only: the other person's shift_id from find_shifts" },
        replacement_employee_id: { type: "string", description: "cover_shift only: employee_id (from find_crew) of the person taking the shift" },
        employee_id: { type: "string", description: "add_shift only: employee_id from find_crew" },
        date: { type: "string", description: "add_shift / create_event (one-time): YYYY-MM-DD" },
        start_time: { type: "string", description: "add_shift / change_shift / create_event: HH:MM 24h. Omit when the manager didn't say a start." },
        end_time: { type: "string", description: "add_shift / change_shift / create_event: HH:MM 24h. Omit when the manager didn't say an end." },
        ...(acts.create_event ? {
          event_name: { type: "string", description: "create_event: the event's name as the manager said it" },
          days: { type: "array", items: { type: "string" }, description: "create_event recurring only: weekday names (\"every Monday and Thursday\" = [\"Monday\",\"Thursday\"]). Omit for one-time." },
          category: { type: "string", description: "create_event: the category name the manager said. Omit if none said." },
          create_category: { type: "boolean", description: "create_event: true only when the manager asked for a NEW category" },
          category_color: { type: "string", description: "create_event: the color word the manager said for a new category, exactly as said" },
          no_category: { type: "boolean", description: "create_event: true when the manager said no category" },
          notes: { type: "string", description: "create_event: notes, only if the manager said some" },
          daily_task: { type: "boolean", description: "create_event: true only if the manager said to make it a daily task" },
          meeting: { type: "boolean", description: "create_event: the punch-in Meeting box. true only when the manager separately says it's a meeting or attendees punch in (\"it's a meeting\"). The word meeting in the event's NAME (\"Staff meeting\") does NOT count: leave false." },
          tag_roles: { type: "array", items: { type: "string" }, description: "create_event: roles to tag, as the manager said them (\"the managers\", \"shift managers\")" },
        } : {}),
        template_id: { type: "string", description: "add_shift only: a template_id from the list, or 'none' for from scratch / no template. Omit to show the list." },
        title: PROPOSE_TASK_TOOL.function.parameters.properties.title,
        employee_ids: PROPOSE_TASK_TOOL.function.parameters.properties.employee_ids,
        roles: PROPOSE_TASK_TOOL.function.parameters.properties.roles,
        duration: PROPOSE_TASK_TOOL.function.parameters.properties.duration,
      },
      required: ["action"],
    },
  },
});
const COVER_CANDIDATES_TOOL = {
  type: "function",
  function: {
    name: "cover_candidates",
    description: "Cover a shift, step 2: the app's ranked list of who can take this shift (shown on screen). Saves nothing.",
    parameters: { type: "object", properties: { shift_id: { type: "string" } }, required: ["shift_id"] },
  },
};
const CANCEL_PENDING_TOOL = {
  type: "function",
  function: {
    name: "cancel_pending_action",
    description: "The manager wants to drop the preview (task or cover) that is on screen (e.g. 'never mind', 'cancel', 'forget it').",
    parameters: { type: "object", properties: {} },
  },
};

// === LATENCY HELPERS (speed only; no result changes) ===
let isColdStart = true; // true for the first request in this isolate
type Settled<T> = { ok: true; v: T } | { ok: false; e: unknown };
function settle<T>(p: Promise<T>): Promise<Settled<T>> { return p.then((v) => ({ ok: true as const, v }), (e) => ({ ok: false as const, e })); }
function unwrapSettled<T>(s: Settled<T>): T { if (s.ok) return s.v; throw s.e; }

// Does this store have any saved Theo memory? Cached ~5 min per isolate. Errors fail open (true).
const knowledgeCache = new Map<string, { has: boolean; expiry: number }>();
async function locationHasKnowledge(admin: any, locationId: string): Promise<boolean> {
  const c = knowledgeCache.get(locationId);
  if (c && Date.now() < c.expiry) return c.has;
  try {
    const { data, error } = await admin.from("theo_knowledge").select("id").eq("location_id", locationId).limit(1);
    if (error) return true;
    const has = (data || []).length > 0;
    knowledgeCache.set(locationId, { has, expiry: Date.now() + 5 * 60_000 });
    return has;
  } catch { return true; }
}
// Same theo-memory "search" call as before; any failure -> [] (as before).
async function callTheoMemory(locationId: any, query: string): Promise<any[]> {
  try {
    const memResp = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/theo-memory`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action: "search", location_id: locationId, query }),
    });
    if (memResp.ok) {
      const memData = await memResp.json();
      return memData.results || [];
    }
  } catch (e) {
    console.error("Vector memory search failed, falling back to text:", e);
  }
  return [];
}

async function activeCrewAt(admin: any, locationId: string): Promise<{ id: string; full_name: string; nickname: string | null }[]> {
  const { data: ul } = await admin.from("user_locations").select("user_id").eq("location_id", locationId);
  const ids = (ul || []).map((r: any) => r.user_id);
  if (!ids.length) return [];
  const { data } = await admin.from("profiles").select("id, full_name, nickname").in("id", ids).eq("is_active", true);
  return data || [];
}

const crewName = (p: { full_name: string; nickname: string | null }) => {
  const parts = (p.full_name || "").trim().split(/\s+/);
  return p.nickname?.trim() && parts.length > 1 ? [p.nickname.trim(), ...parts.slice(1)].join(" ") : (p.nickname?.trim() || p.full_name);
};

function validateTaskProposal(args: any, crew: { id: string; full_name: string; nickname: string | null }[]): { ok: true; proposal: any } | { ok: false; error: string } {
  if (args?.action !== "create_task") return { ok: false, error: "Only create_task exists." };
  const title = typeof args.title === "string" ? args.title.trim().slice(0, 200) : "";
  if (!title) return { ok: false, error: "No task title. Ask the manager what the task is." };
  const ids: string[] = Array.isArray(args.employee_ids) ? [...new Set(args.employee_ids.filter((x: any) => typeof x === "string"))] as string[] : [];
  const roles: string[] = Array.isArray(args.roles) ? [...new Set(args.roles.filter((x: any) => typeof x === "string"))] as string[] : [];
  const byId = new Map(crew.map((c) => [c.id, c]));
  const badId = ids.find((id) => !byId.has(id));
  if (badId) return { ok: false, error: `employee_id ${badId} is not an active crew member at this store. Use find_crew, or ask the manager who they meant.` };
  const badRole = roles.find((r) => !TASK_ROLES[r]);
  if (badRole) return { ok: false, error: `${badRole} is not a real role.` };
  if (!ids.length && !roles.length) return { ok: false, error: "Nobody assigned. Ask the manager who it's for (a person or a role)." };
  const duration = TASK_DURATIONS.includes(args.duration) ? args.duration : "none";
  return {
    ok: true,
    proposal: {
      id: crypto.randomUUID(),
      action: "create_task",
      title,
      employees: ids.map((id) => ({ id, name: crewName(byId.get(id)!) })),
      roles,
      duration,
    },
  };
}

// Execute tool calls against the database
const MANAGER_PLUS_ROLES = ["manager", "general_manager", "admin", "org_admin", "brand_admin", "super_admin"];

async function executeTool(supabase: any, toolName: string, args: any, timezone: string, userId?: string, userRole?: string, ctx: { userClient?: any; today?: string; exposeIds?: boolean; locationId?: string; blended?: BlendedLabor } = {}): Promise<string> {
  const storeToday = ctx.today || new Date().toLocaleDateString("en-CA", { timeZone: timezone });
  const offset = getTzOffset(timezone);
  // Per-person wage/cost data is manager+ only.
  const canSeeWages = MANAGER_PLUS_ROLES.includes(userRole || "") && !ctx.blended;
  const blendedFor = (loc: string) => (ctx.blended && loc === ctx.locationId ? ctx.blended : null);
  try {
    // Only when a specific store is requested: the caller must have access to it.
    // Tools without a location (org-wide, admin queries) are never refused here.
    if (args?.location_id && userId) {
      const { data: hasAccess, error: accessErr } = await supabase.rpc("has_location_access", {
        _user_id: userId,
        _location_id: args.location_id,
      });
      if (accessErr || hasAccess !== true) {
        return JSON.stringify({ error: "You don't have access to that location." });
      }
    }
    switch (toolName) {
      case "query_sales": {
        if (args.period != null) {
          if (!["day", "week", "month"].includes(args.period) || typeof args.start_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(args.start_date)) return JSON.stringify({ error: "Invalid sales period or date" });
          const snapshot = await readSalesPeriods(ctx.userClient || supabase, args.location_id, args.start_date);
          const totals = snapshot.periods[args.period];
          const labor = ctx.userClient ? await fetchStoreLaborRows(ctx.userClient, args.location_id, totals.start, totals.end, blendedFor(args.location_id)) : { rows: null };
          return JSON.stringify({ period: args.period, business_date: snapshot.today, timezone: snapshot.zone, totals: { ...totals, labor: laborTotals(labor.rows, totals.sales) } });
        }
        const endDate = args.end_date || args.start_date;
        const { data, error } = await supabase
          .from("sales_cache")
          .select("sale_date, net_sales, guest_count, pizza_count, avg_ticket, living_projection, override_projection, initial_projection, pace_adjusted_projection, pace_calculated_at, hourly_data, payments_data, product_mix")
          .eq("location_id", args.location_id)
          .gte("sale_date", args.start_date)
          .lte("sale_date", endDate)
          .order("sale_date");
        if (error) {
          console.error("query_sales error:", error);
          return JSON.stringify({ error: error.message });
        }

        const results = (data || []).map((row: any) => {
          const projection = resolveGoal(row);
          const r: any = {
            date: row.sale_date,
            net_sales: row.net_sales,
            guest_count: row.guest_count,
            pizza_count: row.pizza_count,
            avg_ticket: row.avg_ticket,
            projection,
            payments: row.payments_data ?? null,
          };
          // Sanity flag for suspiciously low projections on future dates
          if (projection > 0 && projection < 500 && row.net_sales === 0) {
            r._warning = "This projection looks suspiciously low — may be a stale override or data error.";
          }
          if (row.sale_date === storeToday) {
            const sold = Number(row.net_sales) || 0;
            const goal = rowGoal(row);
            const pace = sold >= 100 ? todayPaceOf(row, timezone) : null;
            const st = paceStatus(sold, pace, goal);
            r.goal = goal;
            r.pace = st && pace != null ? Math.round(pace) : null;
            r.pace_vs_goal_pct = st ? st.pct : null;
            r.pace_status = st ? st.status : "pace not available yet";
            if (st && pace != null) r.pace_gap = Math.round(pace - goal);
          } else if (row.sale_date < storeToday) {
            r.goal = rowGoal(row);
          }
          if (args.include_hourly && row.hourly_data) r.hourly = row.hourly_data;
          return r;
        });

        // Aggregate product mix across all days in the range
        if (args.include_product_mix) {
          let workingData = data || [];
          
          // Detect days missing product mix and backfill from QU API
          const missingMixDates = workingData
            .filter((row: any) => !row.product_mix || !Array.isArray(row.product_mix) || (row.product_mix as any[]).length === 0)
            .map((row: any) => row.sale_date as string);
          
          if (missingMixDates.length > 0 && missingMixDates.length <= 31) {
            console.log(`[ai-assistant] Backfilling p-mix for ${missingMixDates.length} dates via sales-service`);
            try {
              const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
              const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
              const syncResp = await fetch(`${supabaseUrl}/functions/v1/sales-service?action=sync-dates`, {
                method: "POST",
                headers: { "Content-Type": "application/json", "Authorization": `Bearer ${supabaseKey}` },
                body: JSON.stringify({ locationId: args.location_id, dates: missingMixDates }),
              });
              if (syncResp.ok) {
                console.log(`[ai-assistant] P-mix backfill complete, re-querying cache`);
                // Re-query cache to get the freshly synced data
                const { data: freshData } = await supabase
                  .from("sales_cache")
                  .select("sale_date, net_sales, guest_count, pizza_count, avg_ticket, living_projection, override_projection, initial_projection, hourly_data, product_mix")
                  .eq("location_id", args.location_id)
                  .gte("sale_date", args.start_date)
                  .lte("sale_date", endDate)
                  .order("sale_date");
                if (freshData) workingData = freshData;
              } else {
                console.error(`[ai-assistant] P-mix backfill failed: ${syncResp.status}`);
              }
            } catch (backfillErr) {
              console.error(`[ai-assistant] P-mix backfill error:`, backfillErr);
            }
          }
          
          const mixMap: Record<string, { quantity: number; sales: number }> = {};
          let daysWithMix = 0;
          for (const row of workingData) {
            if (row.product_mix && Array.isArray(row.product_mix) && (row.product_mix as any[]).length > 0) daysWithMix++;
            if (row.product_mix && Array.isArray(row.product_mix)) {
              for (const item of row.product_mix as any[]) {
                const name = item.itemName || item.name || item.item_name || 'Unknown';
                const qty = Number(item.quantity || item.qty || item.count || 0);
                const sales = Number(item.netSales || item.sales || item.net_sales || 0);
                if (!mixMap[name]) mixMap[name] = { quantity: 0, sales: 0 };
                mixMap[name].quantity += qty;
                mixMap[name].sales += sales;
              }
            }
          }
          const aggregatedMix = Object.entries(mixMap)
            .map(([name, d]) => ({ name, quantity: d.quantity, net_sales: Math.round(d.sales * 100) / 100, price_zero: d.sales === 0 }))
            // Same order as the dashboard's "Top 20 Products by Sales": net sales, highest first, no filter.
            .sort((a, b) => b.net_sales - a.net_sales)
            .map((it, i) => ({ rank: i + 1, ...it }));
          
          const totalDays = workingData.length;
          const mixNote = daysWithMix < totalDays 
            ? `Note: Product mix data is only available for ${daysWithMix} of ${totalDays} days in this range. Totals may be incomplete.` 
            : undefined;

          if (aggregatedMix.length > 0) {
            return JSON.stringify({
              summary: results.length > 1 ? {
                total_net_sales: results.reduce((s: number, r: any) => s + (r.net_sales || 0), 0),
                total_guests: results.reduce((s: number, r: any) => s + (r.guest_count || 0), 0),
                days: totalDays,
                days_with_product_mix: daysWithMix,
                date_range: `${args.start_date} to ${endDate}`,
              } : undefined,
              daily: results.length <= 7 ? results : undefined,
              product_mix_ranking: "Ranked by net sales, highest first — same as the dashboard's Top 20 Products by Sales. price_zero items are free add-ons/modifiers.",
              product_mix: aggregatedMix.slice(0, 50),
              product_mix_note: mixNote,
            });
          }
        }

        return JSON.stringify(results.length ? results : { message: "No sales data found for this date range." });
      }

      case "query_labor": {
        const endDate = args.end_date || args.start_date;
        // Day totals (hours, cost, net sales, labor %) come ONLY from get_store_labor,
        // called as the signed-in user. Never total labor_cache rows; never fall back.
        const result: any = {};
        const { rows: storeRows, error: storeErr } = ctx.userClient
          ? await fetchStoreLaborRows(ctx.userClient, args.location_id, args.start_date, endDate, blendedFor(args.location_id))
          : { rows: null, error: "no user client" };
        if (storeErr || !storeRows) {
          result.labor_summary = LABOR_UNAVAILABLE;
        } else {
          const laborGoals = await fetchLaborGoals(ctx.userClient, args.location_id, args.start_date, endDate);
          result.labor_summary = laborByDay(storeRows, args.start_date, endDate, laborGoals);
          // Per-employee breakdown (manager+ only) may still come from labor_cache, but only
          // from the row whose source matches the one get_store_labor used for that day.
          if (canSeeWages) {
            const srcByDate: Record<string, string> = {};
            storeRows.forEach((r: any) => { srcByDate[String(r.date).slice(0, 10)] = r.source; });
            const { data: bd } = await supabase
              .from("labor_cache")
              .select("labor_date, source, employee_breakdown")
              .eq("location_id", args.location_id)
              .gte("labor_date", args.start_date)
              .lte("labor_date", endDate);
            const byDate: Record<string, any> = {};
            (bd || []).forEach((row: any) => {
              if (srcByDate[row.labor_date] && row.source === srcByDate[row.labor_date] && row.employee_breakdown) byDate[row.labor_date] = row.employee_breakdown;
            });
            result.labor_summary = result.labor_summary.map((d: any) => byDate[d.date] ? { ...d, employee_breakdown: byDate[d.date] } : d);
          }
        }

        if (args.include_punches) {
          const win = await rangeWindow(supabase, args.location_id, args.start_date, endDate);
          const startTs = win?.start_at || `${args.start_date}T00:00:00${offset}`;
          const endTs = win?.end_at || `${addDays(endDate, 1)}T00:00:00${offset}`;
          result.business_day_window = win;
          const { data: punches, error: punchError } = await supabase
            .from("time_punches")
            .select("user_id, punch_type, punch_time, notes, profiles!time_punches_user_id_fkey(full_name)")
            .eq("location_id", args.location_id)
            .gte("punch_time", startTs)
            .lte("punch_time", endTs)
            .order("punch_time");

          if (punchError) {
            console.error("query_labor punches error:", punchError);
            result.punches_error = punchError.message;
          } else {
            let punchResults = (punches || []).map((p: any) => {
              // Convert UTC punch_time to local timezone for accurate display
              const utcDate = new Date(p.punch_time);
              const localTime = utcDate.toLocaleString("en-US", { 
                timeZone: timezone, 
                hour: "numeric", 
                minute: "2-digit", 
                hour12: true 
              });
              const localDate = utcDate.toLocaleDateString("en-CA", { timeZone: timezone });
              return {
                name: p.profiles?.full_name,
                type: p.punch_type,
                time: localTime,
                date: localDate,
                notes: p.notes,
              };
            });
            if (args.employee_name) {
              const q = args.employee_name.toLowerCase();
              punchResults = punchResults.filter((p: any) => p.name?.toLowerCase().includes(q));
            }
            result.punches = punchResults;
          }
        }

        return JSON.stringify(result);
      }

      case "query_schedule": {
        const endDate = args.end_date || args.start_date;
        const { data, error } = await supabase
          .from("scheduled_shifts")
          .select("shift_date, start_time, end_time, is_time_off, user_id, template_id, schedule_id, schedules!inner(location_id, week_start_date, week_end_date, is_published), shift_templates(position, template_name)")
          .eq("schedules.location_id", args.location_id)
          .eq("schedules.is_published", true)
          .gte("shift_date", args.start_date)
          .lte("shift_date", endDate)
          .not("user_id", "is", null)
          .order("shift_date")
          .order("start_time");
        
        if (error) {
          console.error("query_schedule error:", error);
          return JSON.stringify({ error: error.message });
        }

        const userIds = Array.from(new Set((data || []).map((s: any) => s.user_id).filter(Boolean)));
        let profileMap: Record<string, string> = {};

        if (userIds.length > 0) {
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", userIds);
          profileMap = (profiles || []).reduce((acc: Record<string, string>, p: any) => {
            acc[p.id] = p.full_name;
            return acc;
          }, {});
        }

        let results = (data || []).map((s: any) => ({
          date: s.shift_date,
          name: profileMap[s.user_id] || "Unknown",
          ...(ctx.exposeIds ? { employee_id: s.user_id } : {}),
          start: s.start_time,
          end: s.end_time,
          position: s.shift_templates?.position || s.shift_templates?.template_name || null,
          time_off: s.is_time_off,
        }));

        if (args.employee_name) {
          const q = args.employee_name.toLowerCase();
          results = results.filter((s: any) => s.name?.toLowerCase().includes(q));
        }
        if (results.length) return JSON.stringify(results);
        if ((data || []).length === 0) {
          // Is there any published schedule covering this range at all?
          const { data: pub } = await supabase
            .from("schedules").select("id").eq("location_id", args.location_id).eq("is_published", true)
            .gte("week_end_date", args.start_date).lte("week_start_date", endDate).limit(1);
          if (!pub || pub.length === 0) {
            const marker: any = { no_published_schedule: true, message: "There's no published schedule for that week." };
            if (MANAGER_PLUS_ROLES.includes(userRole || "")) {
              const { count } = await supabase
                .from("scheduled_shifts")
                .select("id, schedules!inner(location_id, is_published)", { count: "exact", head: true })
                .eq("schedules.location_id", args.location_id)
                .eq("schedules.is_published", false)
                .gte("shift_date", args.start_date)
                .lte("shift_date", endDate)
                .not("user_id", "is", null);
              marker.draft_shifts = count || 0;
              marker.draft_note = "Draft shifts are not the schedule — only mention the count, never list them as who is working.";
            }
            return JSON.stringify(marker);
          }
        }
        return JSON.stringify({ message: "No scheduled shifts found for this date range on the published schedule." });
      }

      case "query_task_history": {
        // Same logic as Tasks > History, run as the signed-in user (never the admin client).
        if (!ctx.userClient) return JSON.stringify({ error: "Task history needs the signed-in user." });
        const histDow = getDateDayOfWeekInTimezone(new Date(), timezone); // Mon=0, like the History page
        const { data: histHours } = await ctx.userClient
          .from("location_hours").select("close_time")
          .eq("location_id", args.location_id).eq("day_of_week", histDow).maybeSingle();
        const histResult = await runQueryTaskHistory(ctx.userClient, args, {
          timezone, closeTime: histHours?.close_time || null, today: storeToday, now: new Date(),
          // Open-task add-on: admin client, only after has_location_access for this user (checked inside).
          ...(userId ? { openTasks: { admin: supabase, userId } } : {}),
        });
        return JSON.stringify(histResult);
      }
      case "query_checklist_items": {
        // Item-level fallback; expected items = Tasks > History's set. Signed-in user only.
        if (!ctx.userClient) return JSON.stringify({ error: "Checklist items need the signed-in user." });
        const ciDow = getDateDayOfWeekInTimezone(new Date(), timezone);
        const { data: ciHours } = await ctx.userClient
          .from("location_hours").select("close_time")
          .eq("location_id", args.location_id).eq("day_of_week", ciDow).maybeSingle();
        const ciResult = await runQueryChecklistItems(ctx.userClient, args, {
          timezone, closeTime: ciHours?.close_time || null, today: storeToday, now: new Date(),
        });
        return JSON.stringify(ciResult);
      }
      case "query_checklists": {
        const cWin = await dayWindow(supabase, args.location_id, args.date);
        const startTs = cWin?.start_at || `${args.date}T00:00:00${offset}`;
        const endTs = cWin?.end_at || `${addDays(args.date, 1)}T00:00:00${offset}`;

        const { data, error } = await supabase
          .from("checklist_submissions")
          .select(`
            submitted_at, submitted_by, 
            profiles!checklist_submissions_submitted_by_fkey(full_name), 
            checklists(title),
            checklist_responses(
              item_id, response_text, response_image_url, created_at,
              extracted_temperature, temperature_valid, completed_by,
              checklist_items(question, item_type, requires_temperature_validation)
            )
          `)
          .eq("location_id", args.location_id)
          .gte("submitted_at", startTs)
          .lte("submitted_at", endTs);

        if (error) {
          console.error("query_checklists error:", error);
          return JSON.stringify({ error: error.message });
        }

        const completedByIds = new Set<string>();
        (data || []).forEach((s: any) => {
          s.checklist_responses?.forEach((r: any) => {
            if (r.completed_by) completedByIds.add(r.completed_by);
          });
        });
        
        let profileMap: Record<string, string> = {};
        if (completedByIds.size > 0) {
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", Array.from(completedByIds));
          (profiles || []).forEach((p: any) => { profileMap[p.id] = p.full_name; });
        }

        let results = (data || []).map((s: any) => {
          const base: any = {
            checklist: s.checklists?.title,
            submitted_by: s.profiles?.full_name,
            submitted_at: s.submitted_at,
            business_date: args.date,
            responses_count: s.checklist_responses?.length || 0,
          };

          if (s.checklist_responses) {
            let responses = s.checklist_responses.map((r: any) => ({
              question: r.checklist_items?.question,
              item_type: r.checklist_items?.item_type,
              answer: r.response_text,
              temperature: r.extracted_temperature,
              temp_valid: r.temperature_valid,
              completed_by: r.completed_by ? profileMap[r.completed_by] || r.completed_by : s.profiles?.full_name,
              completed_at: r.created_at || s.submitted_at,
              has_photo: !!r.response_image_url,
            }));

            if (args.item_keyword) {
              const rawKeyword = String(args.item_keyword).toLowerCase().trim();
              const stopWords = new Set(["the", "a", "an", "to", "for", "of", "on", "in", "at", "did", "does", "do", "is", "are", "was", "were", "who", "what", "when", "where", "how", "today", "yesterday"]);
              const keywordTokens = Array.from(new Set(
                rawKeyword
                  .replace(/[^a-z0-9\s-]/g, " ")
                  .split(/\s+/)
                  .filter((t) => t.length >= 3 && !stopWords.has(t))
              ));

              responses = responses.filter((r: any) => {
                const haystack = `${r.question || ""} ${r.answer || ""}`.toLowerCase();
                if (!haystack) return false;
                if (rawKeyword && haystack.includes(rawKeyword)) return true;
                if (keywordTokens.length === 0) return false;
                return keywordTokens.some((token) => haystack.includes(token));
              });
            }
            base.responses = responses;
          }
          return base;
        });

        if (args.checklist_title) {
          const q = args.checklist_title.toLowerCase();
          results = results.filter((r: any) => r.checklist?.toLowerCase().includes(q));
        }
        return JSON.stringify(results.length ? results : { message: "No checklist submissions found for this date." });
      }

      case "query_logbook": {
        let catFilter: string[] = [];
        if (args.category_name) {
          const { data: cats } = await supabase
            .from("logbook_categories")
            .select("id, name")
            .eq("location_id", args.location_id)
            .eq("is_active", true)
            .ilike("name", `%${args.category_name}%`);
          catFilter = (cats || []).map((c: any) => c.id);
          if (catFilter.length === 0) {
            return JSON.stringify({ message: `No logbook category matching "${args.category_name}" found.` });
          }
        }

        let query = supabase
          .from("logbook_entries")
          .select(`
            id, entry_date, created_at, category_id,
            logbook_categories(name),
            profiles(full_name),
            logbook_entry_values(field_id, value_text, value_number, logbook_fields(field_name, field_type))
          `)
          .eq("location_id", args.location_id)
          .eq("entry_date", args.date)
          .order("created_at", { ascending: false });

        if (catFilter.length > 0) {
          query = query.in("category_id", catFilter);
        }

        const { data: entries, error: logError } = await query.limit(50);
        if (logError) {
          console.error("query_logbook error:", logError);
          return JSON.stringify({ error: logError.message });
        }

        const results = (entries || []).map((e: any) => {
          const entry: any = {
            category: e.logbook_categories?.name,
            submitted_by: e.profiles?.full_name,
            submitted_at: e.created_at,
          };

          const values: any[] = [];
          (e.logbook_entry_values || []).forEach((v: any) => {
            const fieldName = v.logbook_fields?.field_name || "value";
            const fieldType = v.logbook_fields?.field_type;
            
            if (v.value_text) {
              try {
                const parsed = JSON.parse(v.value_text);
                values.push({ field: fieldName, type: fieldType, data: parsed });
              } catch {
                values.push({ field: fieldName, type: fieldType, text: v.value_text });
              }
            } else if (v.value_number !== null && v.value_number !== undefined) {
              values.push({ field: fieldName, type: fieldType, number: v.value_number });
            }
          });

          if (values.length > 0) entry.details = values;

          if (args.entry_keyword) {
            const kw = args.entry_keyword.toLowerCase();
            const searchText = JSON.stringify(entry).toLowerCase();
            if (!searchText.includes(kw)) return null;
          }

          return entry;
        }).filter(Boolean);

        return JSON.stringify(results.length ? results : { message: "No logbook entries found for this date." });
      }

      case "query_tasks": {
        const activeOnly = args.active_only !== false;
        let query = supabase
          .from("temporary_tasks")
          .select("id, title, description, icon_name, accent_color, created_at, expires_at, completed_at, completed_by, is_active, is_recurring, frequency_type, task_style, show_on_dashboard, alarm_start_time, alarm_end_time, profiles!temporary_tasks_created_by_fkey(full_name)")
          .eq("location_id", args.location_id);

        if (activeOnly) query = query.eq("is_active", true);
        // Scheduled quick tasks stay hidden until their start (managers see them in Tasks > Edit).
        query = query.or("starts_at.is.null,starts_at.lte." + new Date().toISOString());
        if (args.task_title) query = query.ilike("title", `%${args.task_title}%`);

        const { data: tasks, error: taskError } = await query.order("created_at", { ascending: false }).limit(50);
        if (taskError) {
          console.error("query_tasks error:", taskError);
          return JSON.stringify({ error: taskError.message });
        }

        const includeSubtasks = args.include_subtasks !== false;
        const taskIds = (tasks || []).map((t: any) => t.id);

        let subtaskMap: Record<string, any[]> = {};
        let completionMap: Record<string, any[]> = {};

        if (includeSubtasks && taskIds.length > 0) {
          const { data: subtasks } = await supabase
            .from("temporary_task_subtasks")
            .select("id, task_id, title, order_index, completed_at, completed_by, item_type, days_of_week")
            .in("task_id", taskIds)
            .order("order_index");

          (subtasks || []).forEach((st: any) => {
            if (!subtaskMap[st.task_id]) subtaskMap[st.task_id] = [];
            subtaskMap[st.task_id].push(st);
          });

          const targetDate = args.date || storeToday;
          const tWin = await dayWindow(supabase, args.location_id, targetDate);
          const { data: completions } = await supabase
            .from("task_subtask_completions")
            .select("subtask_id, task_id, completed_by, completed_date, completed_at")
            .in("task_id", taskIds)
            .eq("completed_date", targetDate);
          
          (completions || []).forEach((c: any) => {
            if (!completionMap[c.task_id]) completionMap[c.task_id] = [];
            completionMap[c.task_id].push(c);
          });

          const { data: alarmCompletions } = await supabase
            .from("alarm_task_completions")
            .select("task_id, completed_by, completed_at, interval_key, profiles!alarm_task_completions_completed_by_fkey(full_name)")
            .in("task_id", taskIds)
            .gte("completed_at", tWin?.start_at || `${targetDate}T00:00:00${offset}`)
            .lt("completed_at", tWin?.end_at || `${addDays(targetDate, 1)}T00:00:00${offset}`);

          (alarmCompletions || []).forEach((c: any) => {
            if (!completionMap[c.task_id]) completionMap[c.task_id] = [];
            completionMap[c.task_id].push({ ...c, type: "alarm", completed_by_name: c.profiles?.full_name });
          });
        }

        const allCompletedByIds = new Set<string>();
        Object.values(subtaskMap).flat().forEach((st: any) => { if (st.completed_by) allCompletedByIds.add(st.completed_by); });
        Object.values(completionMap).flat().forEach((c: any) => { if (c.completed_by) allCompletedByIds.add(c.completed_by); });
        (tasks || []).forEach((t: any) => { if (t.completed_by) allCompletedByIds.add(t.completed_by); });

        let profileMap: Record<string, string> = {};
        if (allCompletedByIds.size > 0) {
          const { data: profiles } = await supabase
            .from("profiles")
            .select("id, full_name")
            .in("id", Array.from(allCompletedByIds));
          (profiles || []).forEach((p: any) => { profileMap[p.id] = p.full_name; });
        }

        const results = (tasks || []).map((t: any) => {
          const task: any = {
            title: t.title,
            description: t.description,
            style: t.task_style,
            is_recurring: t.is_recurring,
            frequency: t.frequency_type,
            created_by: t.profiles?.full_name,
            completed: !!t.completed_at,
            completed_by: t.completed_by ? profileMap[t.completed_by] : null,
          };

          if (t.alarm_start_time) {
            task.alarm_window = `${t.alarm_start_time} - ${t.alarm_end_time}`;
          }

          if (includeSubtasks && subtaskMap[t.id]) {
            const todayCompletions = completionMap[t.id] || [];
            task.subtasks = subtaskMap[t.id].map((st: any) => {
              const todayDone = todayCompletions.find((c: any) => c.subtask_id === st.id);
              return {
                title: st.title,
                type: st.item_type,
                completed: !!st.completed_at || !!todayDone,
                completed_by: todayDone?.completed_by_name || (todayDone?.completed_by ? profileMap[todayDone.completed_by] : null) || (st.completed_by ? profileMap[st.completed_by] : null),
              };
            });
            task.total_subtasks = task.subtasks.length;
            task.completed_subtasks = task.subtasks.filter((s: any) => s.completed).length;
          }

          if (completionMap[t.id]?.some((c: any) => c.type === "alarm")) {
            task.alarm_completions = completionMap[t.id]
              .filter((c: any) => c.type === "alarm")
              .map((c: any) => ({
                interval: c.interval_key,
                completed_by: c.completed_by_name || profileMap[c.completed_by],
                completed_at: c.completed_at,
              }));
          }

          return task;
        });

        return JSON.stringify(results.length ? results : { message: "No tasks found." });
      }

      case "query_labor_intelligence": {
        let query = supabase
          .from("labor_insights")
          .select("insight_date, analysis, created_at")
          .eq("location_id", args.location_id)
          .order("insight_date", { ascending: false })
          .limit(5);

        if (args.date) {
          query = supabase
            .from("labor_insights")
            .select("insight_date, analysis, created_at")
            .eq("location_id", args.location_id)
            .eq("insight_date", args.date)
            .limit(1);
        }

        const { data, error } = await query;
        if (error) {
          console.error("query_labor_intelligence error:", error);
          return JSON.stringify({ error: error.message });
        }

        const results = (data || []).map((r: any) => ({
          date: r.insight_date,
          ...r.analysis,
          generated_at: r.created_at,
        }));
        return JSON.stringify(results.length ? results : { message: "No labor intelligence reports found." });
      }

      case "query_inventory": {
        // If calculate_cogs is requested, compute full COGS formula
        if (args.calculate_cogs) {
          // Find the two most recent completed weekly counts for this location
          const { data: recentCounts } = await supabase
            .from("inventory_counts")
            .select("id, period_type, period_end_date, status, counted_at, completed_at, profiles!inventory_counts_counted_by_fkey(full_name)")
            .eq("location_id", args.location_id)
            .eq("status", "completed")
            .eq("period_type", "weekly")
            .order("period_end_date", { ascending: false })
            .limit(2);

          if (!recentCounts || recentCounts.length < 2) {
            return JSON.stringify({ message: "Need at least 2 completed weekly inventory counts to calculate COGS. Currently have " + (recentCounts?.length || 0) + "." });
          }

          const endingCount = recentCounts[0];
          const beginningCount = recentCounts[1];

          const [beginItemsRes, endItemsRes] = await Promise.all([
            supabase.from("inventory_count_items").select("item_id, quantity, cost_at_count, pack_quantity_at_count, inner_pack_quantity_at_count, entered_cases, entered_units, entered_inner_packs").eq("count_id", beginningCount.id),
            supabase.from("inventory_count_items").select("item_id, quantity, cost_at_count, pack_quantity_at_count, inner_pack_quantity_at_count, entered_cases, entered_units, entered_inner_packs").eq("count_id", endingCount.id),
          ]);

          // Collect all item_ids referenced in either count (matches UI logic in PeriodDetailPanel.tsx)
          // CRITICAL: do NOT filter by is_active — deactivated items still need to be valued
          const referencedIds = new Set<string>();
          for (const ci of (beginItemsRes.data || [])) referencedIds.add(ci.item_id);
          for (const ci of (endItemsRes.data || [])) referencedIds.add(ci.item_id);

          const { data: invItems } = await supabase
            .from("inventory_items")
            .select("id, name, cost_per_unit, pack_quantity, pack_quantity_override, inner_pack_quantity, count_units_per_case, brand_item_id, is_recipe, unit, recipe_yield_qty, recipe_yield_unit")
            .in("id", Array.from(referencedIds));

          const itemMap = new Map((invItems || []).map((i: any) => [i.id, i]));

          // Pipeline 1 conversion fallback: resolve brand and load active conversions
          const { data: locRow } = await supabase
            .from("locations").select("organization_id").eq("id", args.location_id).maybeSingle();
          const { data: orgRow } = locRow?.organization_id
            ? await supabase.from("organizations").select("brand_id").eq("id", locRow.organization_id).maybeSingle()
            : { data: null };
          const brandIdForConv = orgRow?.brand_id || null;
          const conversionMap = new Map<string, any>();
          if (brandIdForConv) {
            const { data: convs } = await supabase
              .from("item_conversions")
              .select("brand_template_id, outer_qty, canonical_qty_per_inner")
              .eq("brand_id", brandIdForConv)
              .is("effective_to", null);
            for (const c of convs || []) conversionMap.set(c.brand_template_id, c);
          }

          // PHASE 1: forceLiveData=true (recompute via live data; ignore snapshots).
          const getCountItemLineValue = (ci: any) => {
            const item: any = itemMap.get(ci.item_id);
            const conversion = item?.brand_item_id ? conversionMap.get(item.brand_item_id) : null;
            return calculateCountItemValue(ci, item, conversion, true);
          };

          let beginValue = 0;
          for (const ci of (beginItemsRes.data || [])) {
            beginValue += getCountItemLineValue(ci);
          }
          let endValue = 0;
          for (const ci of (endItemsRes.data || [])) {
            endValue += getCountItemLineValue(ci);
          }

          const weekStartDate = beginningCount.period_end_date;
          const weekEndDate = endingCount.period_end_date;

          const [pfgRes, paRes] = await Promise.all([
            supabase.from("pfg_orders").select("total_amount, delivery_date").eq("location_id", args.location_id)
              .gte("delivery_date", weekStartDate).lte("delivery_date", weekEndDate),
            supabase.from("pa_orders").select("total_amount, delivery_date").eq("location_id", args.location_id)
              .gte("delivery_date", weekStartDate).lte("delivery_date", weekEndDate),
          ]);

          const purchasesCost = [...(pfgRes.data || []), ...(paRes.data || [])].reduce((s: number, o: any) => s + (Number(o.total_amount) || 0), 0);

          const { data: salesRows } = await supabase
            .from("sales_cache")
            .select("net_sales")
            .eq("location_id", args.location_id)
            .gte("sale_date", weekStartDate)
            .lte("sale_date", weekEndDate);

          const totalSales = (salesRows || []).reduce((s: number, r: any) => s + (Number(r.net_sales) || 0), 0);

          const actualUsage = beginValue + purchasesCost - endValue;
          const cogsPercent = totalSales > 0 ? (actualUsage / totalSales) * 100 : 0;

          return JSON.stringify({
            cogs_report: {
              period: `${weekStartDate} to ${weekEndDate}`,
              beginning_inventory: Math.round(beginValue * 100) / 100,
              beginning_count_date: beginningCount.period_end_date,
              beginning_counted_by: beginningCount.profiles?.full_name,
              purchases: Math.round(purchasesCost * 100) / 100,
              pfg_orders: (pfgRes.data || []).length,
              pa_orders: (paRes.data || []).length,
              ending_inventory: Math.round(endValue * 100) / 100,
              ending_count_date: endingCount.period_end_date,
              ending_counted_by: endingCount.profiles?.full_name,
              actual_usage: Math.round(actualUsage * 100) / 100,
              net_sales: Math.round(totalSales * 100) / 100,
              cogs_percent: Math.round(cogsPercent * 10) / 10,
              target_range: "21-22%",
            }
          });
        }

        // Standard inventory query (non-COGS)
        let countQuery = supabase
          .from("inventory_counts")
          .select("id, period_type, period_end_date, status, count_date, counted_at, completed_at, is_late_close, duration_seconds, notes, profiles!inventory_counts_counted_by_fkey(full_name)")
          .eq("location_id", args.location_id)
          .order("period_end_date", { ascending: false })
          .limit(10);

        if (args.period_end_date) countQuery = countQuery.eq("period_end_date", args.period_end_date);
        if (args.status) countQuery = countQuery.eq("status", args.status);

        const { data: counts, error: countError } = await countQuery;
        if (countError) {
          console.error("query_inventory error:", countError);
          return JSON.stringify({ error: countError.message });
        }

        const results = [];
        for (const count of (counts || [])) {
          const period: any = {
            period_type: count.period_type,
            period_end_date: count.period_end_date,
            status: count.status,
            counted_by: count.profiles?.full_name,
            counted_at: count.counted_at,
            is_late_close: count.is_late_close,
            duration_minutes: count.duration_seconds ? Math.round(count.duration_seconds / 60) : null,
          };

          if (args.include_items) {
            const { data: items } = await supabase
              .from("inventory_count_items")
              .select("quantity, entered_cases, entered_units, entered_inner_packs, theoretical_quantity, variance, variance_cost, cost_at_count, pack_quantity_at_count, inner_pack_quantity_at_count, inventory_items(product_name, common_name, category, cost_per_case, cost_per_unit, pack_quantity, pack_quantity_override, inner_pack_quantity, is_recipe, unit, recipe_yield_qty, recipe_yield_unit)")
              .eq("count_id", count.id);

            let itemResults = (items || []).map((i: any) => {
              // Single source of truth — see src/utils/countItemValue.ts (mirrored at top of this file)
              // PHASE 1: forceLiveData=true (recompute via live data; ignore snapshots).
              const totalCost = calculateCountItemValue(i, i.inventory_items, null, true);

              return {
                name: i.inventory_items?.common_name || i.inventory_items?.product_name,
                category: i.inventory_items?.category,
                quantity: i.quantity,
                cases: i.entered_cases,
                units: i.entered_units,
                cost_per_case: i.inventory_items?.cost_per_case,
                total_cost: i.quantity ? Number(totalCost.toFixed(2)) : null,
                variance: i.variance,
                variance_cost: i.variance_cost,
              };
            });

            if (args.item_keyword) {
              const kw = args.item_keyword.toLowerCase();
              itemResults = itemResults.filter((i: any) => 
                (i.name || "").toLowerCase().includes(kw) || (i.category || "").toLowerCase().includes(kw)
              );
            }

            period.items = itemResults;
            period.total_items = itemResults.length;
            period.total_value = Number(itemResults.reduce((sum: number, i: any) => sum + (i.total_cost || 0), 0).toFixed(2));
          }

          results.push(period);
        }

        return JSON.stringify(results.length ? results : { message: "No inventory counts found." });
      }

      case "query_catering": {
        const endDate = args.end_date || args.start_date;
        let query = supabase
          .from("catering_orders")
          .select("customer_name, pickup_date, pickup_time, status, items, headcount, total_price, notes, order_number, vendor, contact_phone, source_url, completed_at, profiles!catering_orders_created_by_fkey(full_name)")
          .eq("location_id", args.location_id)
          .gte("pickup_date", args.start_date)
          .lte("pickup_date", endDate)
          .order("pickup_date")
          .order("pickup_time");

        if (args.status) query = query.eq("status", args.status);

        const { data, error } = await query;
        if (error) {
          console.error("query_catering error:", error);
          return JSON.stringify({ error: error.message });
        }

        let results = (data || []).map((o: any) => ({
          customer: o.customer_name,
          pickup_date: o.pickup_date,
          pickup_time: o.pickup_time,
          status: o.status,
          headcount: o.headcount,
          total_price: o.total_price,
          items: o.items,
          notes: o.notes,
          order_number: o.order_number,
          vendor: o.vendor,
          contact_phone: o.contact_phone,
          created_by: o.profiles?.full_name,
        }));

        if (args.customer_name) {
          const q = args.customer_name.toLowerCase();
          results = results.filter((o: any) => o.customer?.toLowerCase().includes(q));
        }

        return JSON.stringify(results.length ? results : { message: "No catering orders found for this date range." });
      }

      case "query_availability": {
        let query = supabase
          .from("availability_requests")
          .select("request_type, time_scope, start_date, end_date, start_time, end_time, hours_requested, status, notes, denial_reason, created_at, reviewed_at, profiles!availability_requests_user_id_fkey(full_name), reviewer:profiles!availability_requests_reviewed_by_fkey(full_name)", { count: "exact" })
          .eq("location_id", args.location_id)
          .order("start_date", { ascending: true });

        if (args.start_date) query = query.gte("start_date", args.start_date);
        if (args.end_date) query = query.lte("start_date", args.end_date);
        if (args.status) query = query.eq("status", args.status);

        const { data, error, count: matchCount } = await query.limit(50);
        if (error) {
          console.error("query_availability error:", error);
          return JSON.stringify({ error: error.message });
        }

        let results = (data || []).map((r: any) => ({
          employee: r.profiles?.full_name,
          type: r.request_type,
          scope: r.time_scope,
          start_date: r.start_date,
          end_date: r.end_date,
          start_time: r.start_time,
          end_time: r.end_time,
          hours: r.hours_requested,
          status: r.status,
          notes: r.notes,
          denial_reason: r.denial_reason,
          requested_at: r.created_at,
          reviewed_by: r.reviewer?.full_name,
          reviewed_at: r.reviewed_at,
        }));

        if (args.employee_name) {
          const q = args.employee_name.toLowerCase();
          results = results.filter((r: any) => r.employee?.toLowerCase().includes(q));
        }

        const { data: pend } = await supabase.from("availability_requests").select("start_date, end_date").eq("location_id", args.location_id).eq("status", "pending");
        const pendRows = pend || [];
        const pendingUpcoming = pendRows.filter((r: any) => (r.end_date || r.start_date) >= storeToday).length;
        const total = args.employee_name ? results.length : (matchCount ?? results.length);
        return JSON.stringify({
          pending_total: pendRows.length,
          pending_upcoming: pendingUpcoming,
          pending_past_dated: pendRows.length - pendingUpcoming,
          counts_note: "pending_* counts are for the whole store, all dates. Quote these counts; do not count the list.",
          showing: `showing ${results.length} of ${total}`,
          requests: results,
          message: results.length ? undefined : "No availability/time-off requests found for that filter.",
        });
      }

      // === NEW TOOL IMPLEMENTATIONS ===

      case "query_tips": {
        const endDate = args.end_date || args.start_date;
        const { data, error } = await supabase
          .from("daily_tips")
          .select("tip_date, total_cc_tips, total_cash_tips, fetched_at")
          .eq("location_id", args.location_id)
          .gte("tip_date", args.start_date)
          .lte("tip_date", endDate)
          .order("tip_date");
        
        if (error) return JSON.stringify({ error: error.message });
        
        const results = (data || []).map((r: any) => ({
          date: r.tip_date,
          cc_tips: r.total_cc_tips,
          cash_tips: r.total_cash_tips,
          total_tips: (r.total_cc_tips || 0) + (r.total_cash_tips || 0),
        }));
        return JSON.stringify(results.length ? results : { message: "No tip data found for this date range." });
      }

      case "query_certifications": {
        // Get user IDs at this location
        const { data: locUsers } = await supabase
          .from("user_locations")
          .select("user_id")
          .eq("location_id", args.location_id);
        
        const userIds = (locUsers || []).map((u: any) => u.user_id);
        if (userIds.length === 0) return JSON.stringify({ message: "No employees at this location." });

        // Only active employees
        const { data: activeProfiles } = await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", userIds)
          .eq("is_active", true);
        const activeIds = (activeProfiles || []).map((p: any) => p.id);
        if (activeIds.length === 0) return JSON.stringify({ message: "No employees at this location." });

        let query = supabase
          .from("certifications")
          .select("certification_type, expiration_date, status, approved_at, created_at, profiles!certifications_user_id_fkey(full_name)")
          .in("user_id", activeIds)
          .order("expiration_date");

        if (args.cert_type) query = query.ilike("certification_type", `%${args.cert_type}%`);
        // 'expired' is date-based (expiration_date before the store-local today), not a status column value
        if (args.status === "expired") query = query.lt("expiration_date", storeToday);
        else if (args.status) query = query.eq("status", args.status);

        const { data, error } = await query;
        if (error) return JSON.stringify({ error: error.message });

        const todayDt = DateTime.fromFormat(storeToday, "yyyy-MM-dd", { zone: "utc" });
        let results = (data || []).map((c: any) => {
          const expires = c.expiration_date;
          const expDt = expires ? DateTime.fromFormat(expires, "yyyy-MM-dd", { zone: "utc" }) : null;
          return {
            employee: c.profiles?.full_name,
            type: c.certification_type,
            expires,
            status: c.status,
            is_expired: !!expDt && expDt.isValid && expDt < todayDt,
            days_until_expiry: expDt && expDt.isValid ? Math.round(expDt.diff(todayDt, "days").days) : null,
          };
        });

        if (args.expiring_within_days) {
          const cutoffStr = addDays(storeToday, Number(args.expiring_within_days) || 0);
          results = results.filter((c: any) => c.expires && c.expires <= cutoffStr);
        }

        // Optional missing list: active employees here with no cert matching cert_type (or no certs at all)
        const includeMissing = args.include_missing != null ? !!args.include_missing : !!args.cert_type;
        if (includeMissing) {
          let missQuery = supabase.from("certifications").select("user_id").in("user_id", activeIds);
          if (args.cert_type) missQuery = missQuery.ilike("certification_type", `%${args.cert_type}%`);
          const { data: missData, error: missErr } = await missQuery;
          if (!missErr) {
            const has = new Set((missData || []).map((m: any) => m.user_id));
            const missing = activeProfiles
              .filter((p: any) => !has.has(p.id))
              .map((p: any) => ({ full_name: p.full_name }));
            return JSON.stringify({ certifications: results, missing });
          }
        }

        return JSON.stringify(results.length ? results : { message: "No certifications found." });
      }

      case "query_shift_marketplace": {
        let query = supabase
          .from("shift_offers")
          .select("id, status, created_at, updated_at, offerer:profiles!shift_offers_offered_by_user_id_fkey(full_name), claimer:profiles!shift_offers_claimed_by_user_id_fkey(full_name), shift:scheduled_shifts!inner(shift_date, start_time, end_time, schedule:schedules!inner(location_id))")
          .eq("shift.schedule.location_id", args.location_id);

        if (args.start_date) query = query.gte("shift.shift_date", args.start_date);
        if (args.end_date) query = query.lte("shift.shift_date", args.end_date);
        if (args.status) query = query.eq("status", args.status);

        const { data, error } = await query.order("created_at", { ascending: false }).limit(50);
        if (error) return JSON.stringify({ error: error.message });

        const results = (data || [])
          .map((s: any) => ({
            date: s.shift?.shift_date,
            start: s.shift?.start_time,
            end: s.shift?.end_time,
            status: s.status,
            offered_by: s.offerer?.full_name,
            claimed_by: s.claimer?.full_name,
            posted_at: s.created_at,
            updated_at: s.updated_at,
          }))
          .sort((x: any, y: any) => String(x.date || "").localeCompare(String(y.date || "")));
        return JSON.stringify(results.length ? results : { message: "No shift marketplace offers found." });
      }

      case "query_store_hours": {
        const { data, error } = await supabase
          .from("location_hours")
          .select("day_of_week, open_time, close_time, is_closed")
          .eq("location_id", args.location_id)
          .order("day_of_week");
        
        if (error) return JSON.stringify({ error: error.message });

        const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
        const results = (data || []).map((h: any) => ({
          day: dayNames[h.day_of_week] || h.day_of_week,
          open: h.is_closed ? "CLOSED" : h.open_time,
          close: h.is_closed ? "CLOSED" : h.close_time,
        }));
        return JSON.stringify(results.length ? results : { message: "No store hours configured." });
      }

      case "query_employee_notes": {
        // Get user IDs at this location
        const { data: locUsers } = await supabase
          .from("user_locations")
          .select("user_id")
          .eq("location_id", args.location_id);
        
        const userIds = (locUsers || []).map((u: any) => u.user_id);
        if (userIds.length === 0) return JSON.stringify({ message: "No employees at this location." });

        let query = supabase
          .from("employee_notes")
          .select("note, created_at, profiles!employee_notes_user_id_fkey(full_name), creator:profiles!employee_notes_created_by_fkey(full_name)")
          .in("user_id", userIds)
          .order("created_at", { ascending: false })
          .limit(50);

        const { data, error } = await query;
        if (error) return JSON.stringify({ error: error.message });

        let results = (data || []).map((n: any) => ({
          employee: n.profiles?.full_name,
          note: n.note,
          created_by: n.creator?.full_name,
          created_at: n.created_at,
        }));

        if (args.employee_name) {
          const q = args.employee_name.toLowerCase();
          results = results.filter((n: any) => n.employee?.toLowerCase().includes(q));
        }

        return JSON.stringify(results.length ? results : { message: "No employee notes found." });
      }

      case "query_ovation_reviews": {
        // Fetch reviews via the ovation-service edge function
        const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
        const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
        const tzToday = ctx.today || new Date().toLocaleDateString("en-CA", { timeZone: timezone });
        const winEnd: string = args.end_date || tzToday;
        const winStart: string = args.start_date || addDays(winEnd, -((args.days || 7) - 1));
        const days = Math.max(1, Math.round((Date.parse(tzToday + "T12:00:00Z") - Date.parse(winStart + "T12:00:00Z")) / 86400000) + 2);
        
        try {
          const ovationResp = await fetch(`${supabaseUrl}/functions/v1/ovation-service?action=fetch_reviews`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "Authorization": `Bearer ${supabaseKey}` },
            body: JSON.stringify({ locationId: args.location_id, days, pageSize: 500 }),
          });
          
          if (!ovationResp.ok) {
            return JSON.stringify({ message: "OvationUp is not configured for this location." });
          }
          
          const ovationData = await ovationResp.json();
          
          if (ovationData.error || !ovationData.reviews) {
            return JSON.stringify({ message: ovationData.error || "No OvationUp data available for this location." });
          }
          
          // Keep only reviews whose STORE-LOCAL date is inside the asked window.
          let reviews = (ovationData.reviews || []).filter((r: any) => {
            if (!r.createdAt) return false;
            const d = localDate(r.createdAt, timezone);
            return d >= winStart && d <= winEnd;
          });
          const rated = reviews.filter((r: any) => typeof r.rating === "number");
          const summary = {
            window_start: winStart,
            window_end: winEnd,
            review_count: reviews.length,
            average_rating: rated.length ? Math.round((rated.reduce((a: number, r: any) => a + r.rating, 0) / rated.length) * 100) / 100 : null,
            note: "Quote review_count and average_rating from here. Do not recount the reviews list.",
          };
          
          // Apply filters
          if (args.min_rating) {
            reviews = reviews.filter((r: any) => r.rating >= args.min_rating);
          }
          if (args.max_rating) {
            reviews = reviews.filter((r: any) => r.rating <= args.max_rating);
          }
          if (args.search_keyword) {
            const kw = args.search_keyword.toLowerCase();
            reviews = reviews.filter((r: any) => r.feedback?.toLowerCase().includes(kw));
          }
          
          // Fetch team members at this location to match names in reviews
          const { data: teamProfiles } = await supabase
            .from("user_locations")
            .select("profiles!inner(id, full_name)")
            .eq("location_id", args.location_id);
          
          const teamMembers = (teamProfiles || []).map((tp: any) => ({
            id: tp.profiles.id,
            name: tp.profiles.full_name,
          })).filter((t: any) => t.name);
          
          // Cross-reference reviews with team members — only match against active employees, NOT customer names
          const enrichedReviews = reviews.map((r: any) => {
            const matched: string[] = [];
            if (r.feedback) {
              const feedbackLower = r.feedback.toLowerCase();
              const customerNameLower = (r.customer_name || "").toLowerCase();
              for (const member of teamMembers) {
                const nameParts = member.name.toLowerCase().split(/\s+/);
                const firstName = nameParts[0];
                // Skip if the employee first name matches the customer name (it's the reviewer, not a team member mention)
                if (firstName && customerNameLower.includes(firstName)) continue;
                // Match first name (3+ chars) in feedback text
                if (firstName && firstName.length >= 3 && feedbackLower.includes(firstName)) {
                  matched.push(member.name);
                }
              }
            }
            return {
              ...r,
              matched_employees: matched.length > 0 ? matched : undefined,
            };
          });
          
          const shown = enrichedReviews.slice(0, 25);
          const result: any = {
            summary,
            filtered_count: (args.min_rating || args.max_rating || args.search_keyword) ? enrichedReviews.length : undefined,
            showing: `showing ${shown.length} of ${enrichedReviews.length}`,
            reviews: shown,
          };
          
          if (enrichedReviews.some((r: any) => r.matched_employees)) {
            result.employee_matching_note = "Reviews with matched_employees contain team member names found in the feedback. When presenting these reviews, tag matched employees with [[employee:Full Name]] format so they appear as badges in the chat.";
          }
          
          return JSON.stringify(result);
        } catch (e: any) {
          console.error("query_ovation_reviews error:", e);
          return JSON.stringify({ message: "Could not fetch OvationUp reviews. Integration may not be configured." });
        }
      }

      case "fetch_resource_content": {
        const { resource_name, location_id: resLocId } = args;
        // Call the opus-service edge function to extract content
        const opusResp = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/opus-service`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "fetch_resource_content",
            location_id: resLocId,
            resource_name,
          }),
        });
        const opusData = await opusResp.json();
        if (opusData.error) {
          return JSON.stringify({ error: opusData.error });
        }
        // Extract just the content after [EXTRACTED CONTENT] if present
        const fullContent = opusData.content || "";
        const extractedIdx = fullContent.indexOf("[EXTRACTED CONTENT]");
        if (extractedIdx >= 0) {
          return JSON.stringify({ 
            resource: resource_name,
            content: fullContent.substring(extractedIdx + "[EXTRACTED CONTENT]".length).trim()
          });
        }
        return JSON.stringify({ 
          resource: resource_name,
          content: opusData.already_extracted ? "Content already extracted but no [EXTRACTED CONTENT] marker found." : "Content extraction was triggered. The document may take a moment to process.",
          raw: fullContent.substring(0, 500)
        });
      }

      case "query_my_chats": {
        if (!userId) return JSON.stringify({ error: "User not authenticated" });
        // Build 6A privacy rule: the person's OWN access (database chat rules apply) and only chats at THIS store.
        // Before: read with full access and no store filter, so it also searched the person's chats at other stores.
        const db = ctx.userClient;
        if (!db || !ctx.locationId) return JSON.stringify({ error: "Chat search needs a store." });
        
        const daysBack = Math.min(args.days_back || 14, 90);
        const maxResults = Math.min(args.limit || 20, 50);
        const cutoffDate = new Date(Date.now() - daysBack * 86400000).toISOString();

        // Step 1: Get chat IDs user is a member of
        const { data: memberships, error: memErr } = await db
          .from("chat_members")
          .select("chat_id")
          .eq("user_id", userId);
        
        if (memErr) return JSON.stringify({ error: memErr.message });
        if (!memberships || memberships.length === 0) return JSON.stringify({ message: "You're not a member of any chats." });

        const { data: storeChats } = await db.from("chats").select("id").in("id", memberships.map((m: any) => m.chat_id)).eq("location_id", ctx.locationId);
        const chatIds = (storeChats || []).map((m: any) => m.id);
        if (chatIds.length === 0) return JSON.stringify({ message: "You're not in any chats at this store." });

        // Step 2: Optionally filter by chat title
        let filteredChatIds = chatIds;
        if (args.chat_title) {
          const { data: matchingChats } = await db
            .from("chats")
            .select("id, title")
            .in("id", chatIds)
            .ilike("title", `%${args.chat_title}%`);
          if (matchingChats && matchingChats.length > 0) {
            filteredChatIds = matchingChats.map((c: any) => c.id);
          } else {
            return JSON.stringify({ message: `No chats found matching "${args.chat_title}".` });
          }
        }

        // Step 3: Query messages
        let query = db
          .from("messages")
          .select("id, content, created_at, chat_id, sender_id, profiles:sender_id(full_name), chats:chat_id(title, is_group, is_announcement)")
          .in("chat_id", filteredChatIds)
          .gte("created_at", cutoffDate)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(maxResults);

        if (args.search_keyword) {
          query = query.ilike("content", `%${args.search_keyword}%`);
        }

        const { data: msgs, error: msgErr } = await query;
        if (msgErr) return JSON.stringify({ error: msgErr.message });
        if (!msgs || msgs.length === 0) return JSON.stringify({ message: "No matching messages found." });

        // Step 4: Filter by sender name if specified
        let results = msgs.map((m: any) => ({
          sender: m.profiles?.full_name || "Unknown",
          chat: m.chats?.title || (m.chats?.is_announcement ? "Announcement" : "DM"),
          content: m.content,
          time: new Date(m.created_at).toLocaleString("en-US", { timeZone: timezone, dateStyle: "short", timeStyle: "short" }),
        }));

        if (args.sender_name) {
          const q = args.sender_name.toLowerCase();
          results = results.filter((r: any) => r.sender.toLowerCase().includes(q));
          if (results.length === 0) return JSON.stringify({ message: `No messages found from "${args.sender_name}".` });
        }

        return JSON.stringify({ messages: results, total: results.length });
      }

      case "query_callout_patterns": {
        const endDate = args.end_date || args.start_date;

        const { data: schedules } = await supabase
          .from("schedules")
          .select("id")
          .eq("location_id", args.location_id)
          .eq("is_published", true)
          .gte("week_end_date", args.start_date)
          .lte("week_start_date", endDate);
        const scheduleIds = (schedules || []).map((s: any) => s.id);
        if (scheduleIds.length === 0) {
          return JSON.stringify({ message: "No published schedules in this date range." });
        }

        const { data: shifts, error: sErr } = await supabase
          .from("scheduled_shifts")
          .select("id, user_id, shift_date, start_time, end_time, is_time_off")
          .in("schedule_id", scheduleIds)
          .gte("shift_date", args.start_date)
          .lte("shift_date", endDate)
          .eq("is_time_off", false);
        if (sErr) return JSON.stringify({ error: sErr.message });

        const coWin = await rangeWindow(supabase, args.location_id, args.start_date, endDate);
        if (!coWin) return JSON.stringify({ error: "Couldn't work out the store's business day for those dates." });
        const { data: punches } = await supabase
          .from("time_punches")
          .select("user_id, shift_id, punch_type, punch_time")
          .eq("location_id", args.location_id)
          .gte("punch_time", coWin.start_at)
          .lt("punch_time", coWin.end_at);

        // Resolve names in one batch
        const userIdSet = new Set<string>();
        (shifts || []).forEach((s: any) => userIdSet.add(s.user_id));
        (punches || []).forEach((p: any) => userIdSet.add(p.user_id));
        const { data: profileRows } = userIdSet.size > 0
          ? await supabase.from("profiles").select("id, full_name").in("id", Array.from(userIdSet))
          : { data: [] as any[] };
        const nameMap: Record<string, string> = {};
        (profileRows || []).forEach((p: any) => { nameMap[p.id] = p.full_name; });

        const { data: timeOffs } = await supabase
          .from("availability_requests")
          .select("user_id, start_date, end_date, request_type")
          .eq("location_id", args.location_id)
          .eq("status", "approved")
          .lte("start_date", endDate)
          .gte("end_date", args.start_date);

        const { data: laborRows } = canSeeWages
          ? await supabase
              .from("labor_cache")
              .select("labor_date, employee_breakdown")
              .eq("location_id", args.location_id)
              .gte("labor_date", args.start_date)
              .lte("labor_date", endDate)
          : { data: [] as any[] };
        const wageMap: Record<string, number> = {};
        (laborRows || []).forEach((row: any) => {
          (row.employee_breakdown || []).forEach((e: any) => {
            if (e.user_id && e.wage) wageMap[e.user_id] = Number(e.wage);
          });
        });

        const userPunchedForShift = (userId: string, shiftDate: string, startTime: string) => {
          const shiftStart = localToUtcMs(shiftDate, startTime, timezone);
          return (punches || []).some((p: any) => {
            if (p.user_id !== userId || p.punch_type !== "clock_in") return false;
            const pTime = new Date(p.punch_time).getTime();
            return Math.abs(pTime - shiftStart) <= 90 * 60 * 1000;
          });
        };
        const userOnApprovedTimeOff = (userId: string, shiftDate: string) =>
          (timeOffs || []).some((t: any) =>
            t.user_id === userId && t.start_date <= shiftDate && t.end_date >= shiftDate
          );

        const callouts: any[] = [];
        for (const shift of shifts || []) {
          if (userPunchedForShift(shift.user_id, shift.shift_date, shift.start_time)) continue;
          if (userOnApprovedTimeOff(shift.user_id, shift.shift_date)) continue;

          const shiftStart = localToUtcMs(shift.shift_date, shift.start_time, timezone);
          const scheduledUserIdsToday = (shifts || [])
            .filter((s: any) => s.shift_date === shift.shift_date)
            .map((s: any) => s.user_id);
          const replacementPunch = (punches || []).find((p: any) => {
            if (p.punch_type !== "clock_in") return false;
            if (scheduledUserIdsToday.includes(p.user_id)) return false;
            const pTime = new Date(p.punch_time).getTime();
            return Math.abs(pTime - shiftStart) <= 2 * 60 * 60 * 1000;
          });

          const startMs = localToUtcMs(shift.shift_date, shift.start_time, timezone);
          let endMs = localToUtcMs(shift.shift_date, shift.end_time, timezone);
          if (endMs < startMs) endMs += 86400000;
          const hours = Math.max(0, (endMs - startMs) / 3600000);
          const wage = replacementPunch ? (wageMap[replacementPunch.user_id] || 0) : 0;
          const cost = hours * wage;

          callouts.push({
            date: shift.shift_date,
            employee: nameMap[shift.user_id] || "Unknown",
            scheduled_start: shift.start_time,
            scheduled_end: shift.end_time,
            replacement: replacementPunch ? (nameMap[replacementPunch.user_id] || "Unknown") : null,
            replacement_cost_estimate: Math.round(cost * 100) / 100,
          });
        }

        let filtered = callouts;
        if (args.employee_name) {
          const q = args.employee_name.toLowerCase();
          filtered = callouts.filter((c) => c.employee.toLowerCase().includes(q));
        }

        const byEmployee: Record<string, any> = {};
        filtered.forEach((c) => {
          if (!byEmployee[c.employee]) byEmployee[c.employee] = { name: c.employee, callouts: 0, cost_impact: 0, dates: [] };
          byEmployee[c.employee].callouts++;
          byEmployee[c.employee].cost_impact += c.replacement_cost_estimate;
          byEmployee[c.employee].dates.push(c.date);
        });
        const ranked = Object.values(byEmployee).sort((a: any, b: any) => b.callouts - a.callouts);

        return JSON.stringify({
          business_day_window: coWin,
          total_scheduled_shifts: shifts?.length || 0,
          total_callouts: filtered.length,
          callout_rate_pct: shifts?.length ? Math.round((filtered.length / shifts.length) * 1000) / 10 : 0,
          total_dollar_impact: Math.round(filtered.reduce((s, c) => s + c.replacement_cost_estimate, 0) * 100) / 100,
          by_employee: ranked,
          callouts: filtered.slice(0, 50),
        });
      }

      case "query_punch_patterns": {
        const endDate = args.end_date || args.start_date;
        const threshold = (args.threshold_minutes || 7) * 60 * 1000;
        const patternFilter = args.pattern_type || "all";

        const ppWins = await windowsFor(supabase, args.location_id, args.start_date, endDate);
        const ppWin = await rangeWindow(supabase, args.location_id, args.start_date, endDate);
        if (!ppWin) return JSON.stringify({ error: "Couldn't work out the store's business day for those dates." });
        const bizDate = (iso: string) => businessDateOf(iso, ppWins, timezone);
        const { data: punches, error: pErr } = await supabase
          .from("time_punches")
          .select("user_id, shift_id, punch_type, punch_time, is_auto_punched_out")
          .eq("location_id", args.location_id)
          .gte("punch_time", ppWin.start_at)
          .lt("punch_time", ppWin.end_at)
          .order("punch_time");
        if (pErr) return JSON.stringify({ error: pErr.message });

        const { data: schedules } = await supabase
          .from("schedules")
          .select("id")
          .eq("location_id", args.location_id)
          .eq("is_published", true)
          .gte("week_end_date", args.start_date)
          .lte("week_start_date", endDate);
        const scheduleIds = (schedules || []).map((s: any) => s.id);
        const shiftsRes = scheduleIds.length > 0
          ? await supabase
              .from("scheduled_shifts")
              .select("id, user_id, shift_date, start_time, end_time, is_time_off")
              .in("schedule_id", scheduleIds)
              .gte("shift_date", args.start_date)
              .lte("shift_date", endDate)
              .eq("is_time_off", false)
          : { data: [] as any[] };
        const shifts = shiftsRes.data || [];

        const { data: laborRows } = canSeeWages
          ? await supabase
              .from("labor_cache")
              .select("employee_breakdown")
              .eq("location_id", args.location_id)
              .gte("labor_date", args.start_date)
              .lte("labor_date", endDate)
          : { data: [] as any[] };
        const wageMap: Record<string, number> = {};
        (laborRows || []).forEach((row: any) => {
          (row.employee_breakdown || []).forEach((e: any) => {
            if (e.user_id && e.wage) wageMap[e.user_id] = Number(e.wage);
          });
        });

        const userIdSet2 = new Set<string>();
        (punches || []).forEach((p: any) => userIdSet2.add(p.user_id));
        const { data: profileRows2 } = userIdSet2.size > 0
          ? await supabase.from("profiles").select("id, full_name").in("id", Array.from(userIdSet2))
          : { data: [] as any[] };
        const nameMap: Record<string, string> = {};
        (profileRows2 || []).forEach((p: any) => { nameMap[p.id] = p.full_name; });

        const shiftPunches: Record<string, any> = {};
        (punches || []).forEach((p: any) => {
          const key = p.shift_id || `${p.user_id}-${bizDate(p.punch_time)}`;
          if (!shiftPunches[key]) shiftPunches[key] = { user_id: p.user_id, name: nameMap[p.user_id] || "Unknown", in: null, out: null, auto: false };
          if (p.punch_type === "clock_in" && !shiftPunches[key].in) shiftPunches[key].in = p.punch_time;
          if (p.punch_type === "clock_out") {
            shiftPunches[key].out = p.punch_time;
            if (p.is_auto_punched_out) shiftPunches[key].auto = true;
          }
        });

        const findScheduled = (userId: string, punchInIso: string | null) => {
          if (!punchInIso) return null;
          const date = bizDate(punchInIso);
          const punchMs = new Date(punchInIso).getTime();
          let best: any = null;
          let bestDiff = Infinity;
          shifts.forEach((s: any) => {
            if (s.user_id !== userId || s.shift_date !== date) return;
            const schedMs = localToUtcMs(s.shift_date, s.start_time, timezone);
            const diff = Math.abs(schedMs - punchMs);
            if (diff < bestDiff && diff <= 4 * 60 * 60 * 1000) {
              bestDiff = diff;
              best = s;
            }
          });
          return best;
        };

        const findings: any[] = [];
        const arrivals: any[] = [];
        const graceMin = args.threshold_minutes || 7;
        Object.values(shiftPunches).forEach((sp: any) => {
          const sched = findScheduled(sp.user_id, sp.in);
          if (sched && sp.in) {
            const lateMin = Math.round((new Date(sp.in).getTime() - localToUtcMs(sched.shift_date, sched.start_time, timezone)) / 60000);
            arrivals.push({ employee: sp.name, date: sched.shift_date, scheduled_start: String(sched.start_time).slice(0, 5), first_clock_in: sp.in, minutes_late: Math.max(0, lateMin), late: lateMin > graceMin });
          }

          if (sp.auto && (patternFilter === "all" || patternFilter === "auto_punch")) {
            findings.push({ type: "auto_punch", employee: sp.name, date: (sp.in || sp.out) ? bizDate(sp.in || sp.out) : null, detail: "Forgot to clock out — system auto-punched" });
          }

          if (!sched && sp.in && (patternFilter === "all" || patternFilter === "no_schedule")) {
            findings.push({ type: "no_schedule", employee: sp.name, date: bizDate(sp.in), detail: "Worked without being on the schedule" });
            return;
          }

          if (sched && sp.in && (patternFilter === "all" || patternFilter === "early_in")) {
            const schedMs = localToUtcMs(sched.shift_date, sched.start_time, timezone);
            const inMs = new Date(sp.in).getTime();
            const earlyMs = schedMs - inMs;
            if (earlyMs > threshold) {
              const minutes = Math.round(earlyMs / 60000);
              const wage = wageMap[sp.user_id] || 0;
              const cost = (minutes / 60) * wage;
              findings.push({ type: "early_in", employee: sp.name, date: sched.shift_date, minutes_early: minutes, cost_impact: Math.round(cost * 100) / 100 });
            }
          }

          if (sched && sp.out && (patternFilter === "all" || patternFilter === "late_out")) {
            let schedMs = localToUtcMs(sched.shift_date, sched.end_time, timezone);
            if (sched.end_time < sched.start_time) schedMs += 86400000;
            const outMs = new Date(sp.out).getTime();
            const lateMs = outMs - schedMs;
            if (lateMs > threshold) {
              const minutes = Math.round(lateMs / 60000);
              const wage = wageMap[sp.user_id] || 0;
              const cost = (minutes / 60) * wage;
              findings.push({ type: "late_out", employee: sp.name, date: sched.shift_date, minutes_late: minutes, cost_impact: Math.round(cost * 100) / 100 });
            }
          }
        });

        let filtered = findings;
        if (args.employee_name) {
          const q = args.employee_name.toLowerCase();
          filtered = findings.filter((f) => (f.employee || "").toLowerCase().includes(q));
        }

        const byEmployee: Record<string, any> = {};
        filtered.forEach((f) => {
          if (!byEmployee[f.employee]) byEmployee[f.employee] = { name: f.employee, total: 0, early_in: 0, late_out: 0, no_schedule: 0, auto_punch: 0, cost_impact: 0 };
          byEmployee[f.employee].total++;
          byEmployee[f.employee][f.type]++;
          if (f.cost_impact) byEmployee[f.employee].cost_impact += f.cost_impact;
        });
        const ranked = Object.values(byEmployee).sort((a: any, b: any) => b.total - a.total);
        let arr = arrivals.sort((a, b) => (a.date + a.scheduled_start).localeCompare(b.date + b.scheduled_start));
        if (args.employee_name) { const q = args.employee_name.toLowerCase(); arr = arr.filter((a) => (a.employee || "").toLowerCase().includes(q)); }
        const lateCount = arr.filter((a) => a.late).length;

        return JSON.stringify({
          lateness: {
            grace_minutes: graceMin,
            shifts_checked: arr.length,
            late_count: lateCount,
            summary: lateCount === 0 ? "Nobody was late." : `${lateCount} late arrival${lateCount === 1 ? "" : "s"}.`,
            arrivals: arr.slice(0, 150),
          },
          business_day_window: ppWin,
          total_findings: filtered.length,
          total_dollar_impact: Math.round(filtered.reduce((s, f) => s + (f.cost_impact || 0), 0) * 100) / 100,
          by_employee: ranked,
          findings: filtered.slice(0, 100),
        });
      }

      case "query_crew_performance": {
        const minOccurrences = args.min_occurrences || 2;
        const shiftBlock = args.shift_block || "all";

        const cpWins = await windowsFor(supabase, args.location_id, args.start_date, args.end_date);
        const cpWin = await rangeWindow(supabase, args.location_id, args.start_date, args.end_date);
        if (!cpWin) return JSON.stringify({ error: "Couldn't work out the store's business day for those dates." });
        const { data: punches, error: pErr } = await supabase
          .from("time_punches")
          .select("user_id, punch_type, punch_time")
          .eq("location_id", args.location_id)
          .gte("punch_time", cpWin.start_at)
          .lt("punch_time", cpWin.end_at)
          .order("punch_time");
        if (pErr) return JSON.stringify({ error: pErr.message });

        const { data: salesRows } = await supabase
          .from("sales_cache")
          .select("sale_date, net_sales, hourly_data")
          .eq("location_id", args.location_id)
          .gte("sale_date", args.start_date)
          .lte("sale_date", args.end_date);

        // Day labor totals ONLY from get_store_labor (signed-in user). Never labor_cache.
        const { rows: crewLaborRows, error: crewLaborErr } = ctx.userClient
          ? await fetchStoreLaborRows(ctx.userClient, args.location_id, args.start_date, args.end_date, blendedFor(args.location_id))
          : { rows: null, error: "no user client" };
        if (crewLaborErr || !crewLaborRows) return JSON.stringify(LABOR_UNAVAILABLE);
        const laborRows = crewLaborRows.map((r: any) => ({ labor_date: String(r.date).slice(0, 10), labor_cost: Number(r.cost) || 0, labor_hours: Number(r.hours) || 0 }));

        const salesMap: Record<string, any> = {};
        (salesRows || []).forEach((r: any) => salesMap[r.sale_date] = r);
        const laborMap: Record<string, any> = {};
        (laborRows || []).forEach((r: any) => laborMap[r.labor_date] = r);

        const userIdSet3 = new Set<string>();
        (punches || []).forEach((p: any) => userIdSet3.add(p.user_id));
        const { data: profileRows3 } = userIdSet3.size > 0
          ? await supabase.from("profiles").select("id, full_name").in("id", Array.from(userIdSet3))
          : { data: [] as any[] };
        const nameMap: Record<string, string> = {};
        (profileRows3 || []).forEach((p: any) => { nameMap[p.id] = p.full_name; });

        const dayBlockCrew: Record<string, Set<string>> = {};
        (punches || []).forEach((p: any) => {
          if (p.punch_type !== "clock_in") return;
          const date = businessDateOf(p.punch_time, cpWins, timezone);
          const hour = localHour(p.punch_time, timezone);
          const block = hour < 14 ? "am" : "pm";
          if (shiftBlock !== "all" && block !== shiftBlock) return;
          if (args.day_of_week !== undefined && args.day_of_week !== null) {
            const dow = new Date(`${date}T12:00:00`).getDay();
            if (dow !== args.day_of_week) return;
          }
          const key = `${date}|${block}`;
          if (!dayBlockCrew[key]) dayBlockCrew[key] = new Set();
          dayBlockCrew[key].add(p.user_id);
        });

        const dayBlockOutcome = (date: string, block: string) => {
          const sales = salesMap[date];
          const labor = laborMap[date];
          let blockSales = 0;
          let blockLaborCost = 0;
          let blockLaborHours = 0;

          if (sales?.hourly_data && Array.isArray(sales.hourly_data)) {
            sales.hourly_data.forEach((h: any) => {
              const hour = h.hour;
              if (block === "am" && hour < 14) blockSales += Number(h.sales || 0);
              if (block === "pm" && hour >= 14) blockSales += Number(h.sales || 0);
            });
          }
          if (labor?.labor_cost) {
            blockLaborCost = Number(labor.labor_cost) * 0.5;
            blockLaborHours = Number(labor.labor_hours || 0) * 0.5;
          }
          if (blockSales === 0 && sales?.net_sales) {
            blockSales = Number(sales.net_sales) * 0.5;
          }
          return { sales: blockSales, laborCost: blockLaborCost, laborHours: blockLaborHours };
        };

        const crewMap: Record<string, any> = {};
        Object.entries(dayBlockCrew).forEach(([key, crew]) => {
          const [date, block] = key.split("|");
          const crewKey = Array.from(crew).sort().join(",");
          if (!crewMap[crewKey]) {
            crewMap[crewKey] = {
              members: Array.from(crew).map((id) => nameMap[id] || "Unknown").sort(),
              shifts_worked: 0,
              total_sales: 0,
              total_labor_cost: 0,
              total_labor_hours: 0,
            };
          }
          const out = dayBlockOutcome(date, block);
          crewMap[crewKey].shifts_worked++;
          crewMap[crewKey].total_sales += out.sales;
          crewMap[crewKey].total_labor_cost += out.laborCost;
          crewMap[crewKey].total_labor_hours += out.laborHours;
        });

        const crews = Object.values(crewMap)
          .filter((c: any) => c.shifts_worked >= minOccurrences)
          .map((c: any) => {
            const avg_sales = c.total_sales / c.shifts_worked;
            const avg_labor_pct = c.total_sales > 0 ? (c.total_labor_cost / c.total_sales) * 100 : 0;
            const avg_splh = c.total_labor_hours > 0 ? c.total_sales / c.total_labor_hours : 0;
            return {
              members: c.members,
              shifts_worked: c.shifts_worked,
              avg_sales: Math.round(avg_sales * 100) / 100,
              avg_labor_pct: Math.round(avg_labor_pct * 10) / 10,
              avg_splh: Math.round(avg_splh * 100) / 100,
              composite_score: Math.round(avg_splh * 10) / 10,
            };
          })
          .sort((a: any, b: any) => b.composite_score - a.composite_score);

        return JSON.stringify({
          business_day_window: cpWin,
          total_unique_crews: crews.length,
          total_shift_blocks_analyzed: Object.keys(dayBlockCrew).length,
          top_crews: crews.slice(0, 10),
          worst_crews: crews.slice(-5).reverse(),
          note: "SPLH = Sales Per Labor Hour. Composite is currently SPLH-based. AM = before 14:00, PM = 14:00 onward. Day labor comes from the same labor total as the dashboard; the AM/PM split is a 50/50 estimate. Days with no labor data count as zero labor here — say labor was unavailable rather than quoting labor % for them.",
        });
      }

      default:
        return JSON.stringify({ error: `Unknown tool: ${toolName}` });
    }
  } catch (e) {
    console.error(`Tool ${toolName} exception:`, e);
    return JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" });
  }
}

// Opt-in typed-chat streaming wraps the SAME handler; every other request goes straight to it.
// Warm-up prebuild (best effort, service role, capped ~8s): for stores that asked Theo in the
// last 7 days, fill the shared snapshot cache and the "has saved memory" cache. Labor is NOT
// prewarmed: it is only ever read with the asking person's own access and never cached.
async function prewarmCaches(): Promise<void> {
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data } = await admin.from("theo_ai_usage").select("location_id").gte("created_at", since)
    .not("location_id", "is", null).order("created_at", { ascending: false }).limit(500);
  const ids = [...new Set((data || []).map((r: any) => r.location_id).filter((x: any) => typeof x === "string"))].slice(0, 20);
  await Promise.all(ids.map(async (locationId) => {
    try {
      const [tzRes, bdRes] = await Promise.all([
        admin.from("location_settings").select("timezone").eq("location_id", locationId).maybeSingle(),
        admin.rpc("business_date", { _location_id: locationId, _at: new Date().toISOString() }),
      ]);
      const timezone = tzRes?.data?.timezone || "America/Los_Angeles";
      let today = new Date().toLocaleDateString("en-CA", { timeZone: timezone });
      const bd = bdRes?.data;
      if (typeof bd === "string" && /^\d{4}-\d{2}-\d{2}/.test(bd)) today = bd.slice(0, 10);
      const weekStart = periodBounds(today, timezone).weekStart;
      await Promise.all([
        buildAndStoreSnapshot(admin, locationId, today, addDays(today, -1), addDays(today, 1), weekStart),
        locationHasKnowledge(admin, locationId),
      ]);
    } catch (e) { console.error("[warm] prebuild failed for", locationId, e); }
  }));
}

serve(async (req) => {
  // Keep-warm ping (exact {"warm": true} body): answered before auth and before the stream wrapper.
  if (await isWarmPing(req)) {
    isColdStart = false;
    try {
      await Promise.race([prewarmCaches(), new Promise((r) => setTimeout(r, 8_000))]);
    } catch (e) { console.error("[warm] prebuild error:", e); }
    return warmResponse(corsHeaders);
  }
  if (req.method === "POST") {
    let wants = false;
    try { wants = wantsStream(await req.clone().json()); } catch { /* the handler reports bad bodies as before */ }
    if (wants) return bridge((s) => handleRequest(req, s), corsHeaders);
  }
  return handleRequest(req, null);
});

async function handleRequest(req: Request, streamer: Streamer | null): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  // Latency measurement (written to theo_ai_usage only).
  const reqStart = Date.now();
  const coldStart = isColdStart;
  isColdStart = false;
  let tPreAiMs: number | null = null;
  const tRoundMs: number[] = [];

  try {
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) throw new Error("LOVABLE_API_KEY not configured");

    const authHeader = req.headers.get("authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    
    const supabaseAdmin = createClient(supabaseUrl, supabaseKey);
    const supabaseUser = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader || "" } },
    });

    const { data: { user }, error: authError } = await supabaseUser.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Every role row, reduced to the highest (people can hold more than one).
    const { role: highestRaw, roles: allRoles } = await roleForUser(supabaseAdmin, user.id);
    
    const managerRoles = ["shift_manager", "shift_manager_in_training", "manager", "general_manager", "admin", "org_admin", "fbc", "brand_admin", "super_admin"];
    // Scheduling Manager is its own role (never manager-tier): it may use Theo, with blended-rate labor only.
    const highest = highestRaw && managerRoles.includes(highestRaw)
      ? highestRaw
      : ((allRoles || []).includes("scheduling_manager") ? "scheduling_manager" : highestRaw);
    if (!highest || !(managerRoles.includes(highest) || highest === "scheduling_manager")) {
      return new Response(JSON.stringify({ error: "Insufficient permissions" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userRole = highest;
    const { messages, location_id, location_name, source: usageSource, model_override, reasoning_override, actions_dry_run, action_guard, pending_action, pick, list_context, no_actions } = await req.json();
    // TEMPORARY model bake-off (test only). Honored only for a super admin AND source "bakeoff"
    // AND one of these ids; otherwise ignored and Theo runs on gemini-2.5-flash. Bake-off calls
    // write no usage rows and return token counts instead. Remove after the bake-off.
    const BAKEOFF_MODELS = ["google/gemini-2.5-flash", "google/gemini-3.1-flash-lite", "openai/gpt-6-luna"];
    const bakeoff = usageSource === "bakeoff" && userRole === "super_admin" && BAKEOFF_MODELS.includes(model_override);
    const bakeModel: string | null = bakeoff ? model_override : null;
    // @OPUS questions never stream (their two-step list flow stays as is).
    const opusAsk = Array.isArray(messages) && /@opus\b/i.test(String([...messages].reverse().find((m: any) => m?.role === "user")?.content || ""));
    const toolsCalled: string[] = [];
    const referencedIds: { type: string; id: string; title: string }[] = [];
    // Actions dry-run (bake-off only): propose_action is offered, writes nothing, returns preview_ready.
    const dryRun = bakeoff && actions_dry_run === true;
    const proposals: any[] = [];
    const toolOutputs: any[] = [];
    const lunaEffort = bakeoff && ["none", "low", "medium", "high"].includes(reasoning_override) ? reasoning_override : "none";
    // Store time zone from location_settings (same place useLocationTimezone and the
    // business-day functions read). "Today" is the store's BUSINESS date.
    // Speed: permissions, crew and the memory lookup only need the store id, so they start now and
    // run alongside the time zone / business date / snapshot / labor work. Results are unchanged.
    // no_actions: the iPhone call outside the app (Action Button / Siri / Live Activity) can't confirm changes,
    // so it never gets proposals. App-equivalent grants still decide which read-only lookups it may use.
    const actionsMayRun = !bakeoff && no_actions !== true && (usageSource === "voice" || usageSource === "chat");
    const actionsP: Promise<any> = !bakeoff ? theoActionsAt(supabaseAdmin, user.id, userRole, location_id) : Promise.resolve(null);
    // Crew is only USED after a grant check (and needs a valid store id); fetched early, errors held until used.
    const crewP: Promise<Settled<{ id: string; full_name: string; nickname: string | null }[]>> | null =
      !bakeoff && typeof location_id === "string" && /^[0-9a-f-]{36}$/i.test(location_id) ? settle(activeCrewAt(supabaseAdmin, location_id)) : null;
    const memoryP: Promise<any[] | null> = (async () => {
      try {
        const lastUserMsg = [...messages].reverse().find((m: any) => m.role === "user");
        if (!lastUserMsg?.content) return null;
        const queryText = lastUserMsg.content;
        if (/@opus\b/i.test(queryText)) return null;
        const cleanQuery = queryText.replace(/@opus\b/i, "").trim();
        // No saved memory for this store -> theo-memory would return nothing; skip the call.
        if (location_id && !(await locationHasKnowledge(supabaseAdmin, location_id))) return [];
        return await callTheoMemory(location_id, cleanQuery);
      } catch { return null; }
    })();

    let timezone = "America/Los_Angeles";
    const [tzRes, bdRes] = location_id
      ? await Promise.all([
          supabaseAdmin.from("location_settings").select("timezone").eq("location_id", location_id).maybeSingle(),
          supabaseAdmin.rpc("business_date", { _location_id: location_id, _at: new Date().toISOString() }),
        ])
      : [null, null];
    if (tzRes?.data?.timezone) timezone = tzRes.data.timezone;
    let today = new Date().toLocaleDateString("en-CA", { timeZone: timezone });
    if (location_id) {
      const bd = bdRes?.data;
      if (typeof bd === "string" && /^\d{4}-\d{2}-\d{2}/.test(bd)) today = bd.slice(0, 10);
    }
    const yesterday = addDays(today, -1);
    const tomorrow = addDays(today, 1);
    const weekStart = periodBounds(today, timezone).weekStart;

    // Scheduling Manager: only with store access, and labor priced at the store blended rate.
    let blendedLabor: BlendedLabor = null;
    if (userRole === "scheduling_manager") {
      const vis = location_id ? await getWageVisibility(supabaseAdmin, user.id, location_id) : "none";
      if (vis !== "blended") {
        return new Response(JSON.stringify({ error: "Insufficient permissions" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      blendedLabor = { admin: supabaseAdmin, rate: await getBlendedRate(supabaseAdmin, location_id, today), today };
    }

    // === BUILD CONTEXT SNAPSHOT (cached per location for 60s; labor added per request) ===
    const [cachedSnapshot, laborLines, theoActionsEarly, , onClockLines] = await Promise.all([
      getCachedSnapshot(supabaseAdmin, location_id, today, yesterday, tomorrow, weekStart),
      buildLaborLines(supabaseUser, location_id, yesterday, today, blendedLabor),
      actionsP,
      memoryP,
      buildOnClockLines(supabaseAdmin, location_id, today),
    ]);
    const contextSnapshot = [cachedSnapshot, laborLines, onClockLines].filter(Boolean).join("\n");

    // === RETRIEVE THEO'S LONG-TERM MEMORY ===
    let memoryContext = "";
    try {
      const lastUserMsg = [...messages].reverse().find((m: any) => m.role === "user");
      if (lastUserMsg?.content) {
        const queryText = lastUserMsg.content;
        const isOpusQuery = /@opus\b/i.test(queryText);
        const cleanQuery = queryText.replace(/@opus\b/i, "").trim();

        // Try vector search first for normal questions only.
        // For @OPUS, always use the title index first so search/list mode is deterministic.
        let relevant: any[] = [];

        if (!isOpusQuery) {
          // Started earlier, in parallel with the snapshot (same call, same query text).
          relevant = (await memoryP) ?? (await callTheoMemory(location_id, cleanQuery));
        }

        // Honesty check: if @OPUS is invoked but this location has no active OPUS integration,
        // short-circuit with a clear "not connected" notice instead of silently returning empty.
        let opusNotConnected = false;
        if (isOpusQuery) {
          const { data: opusIntegration } = await supabaseAdmin
            .from("location_integrations")
            .select("id")
            .eq("location_id", location_id)
            .eq("integration_type", "opus")
            .eq("is_active", true)
            .maybeSingle();
          if (!opusIntegration) {
            opusNotConnected = true;
            console.log(`[ai-assistant] @OPUS query but no active integration for location ${location_id}`);
          }
        }

        // Fallback / primary OPUS search
        // OPUS resources are shared across locations in the same brand,
        // so search brand-wide instead of just the current location.
        if (relevant.length === 0 && !opusNotConnected) {
          // Resolve all sibling location IDs in the same brand
          let opusLocationIds: string[] = [location_id];
          try {
            const { data: locData } = await supabaseAdmin
              .from("locations")
              .select("organization_id")
              .eq("id", location_id)
              .single();
            if (locData) {
              const { data: orgData } = await supabaseAdmin
                .from("organizations")
                .select("brand_id")
                .eq("id", locData.organization_id)
                .single();
              if (orgData?.brand_id) {
                const { data: brandOrgs } = await supabaseAdmin
                  .from("organizations")
                  .select("id")
                  .eq("brand_id", orgData.brand_id);
                if (brandOrgs && brandOrgs.length > 0) {
                  const { data: brandLocs } = await supabaseAdmin
                    .from("locations")
                    .select("id")
                    .in("organization_id", brandOrgs.map((o: any) => o.id));
                  if (brandLocs && brandLocs.length > 0) {
                    opusLocationIds = brandLocs.map((l: any) => l.id);
                  }
                }
              }
            }
          } catch (e) {
            console.error("[ai-assistant] Brand location lookup failed:", e);
          }

          if (isOpusQuery && cleanQuery.length > 0) {
            const stopWords = new Set(["how", "what", "when", "where", "why", "make", "show", "find", "pull", "open", "need", "with", "from", "into", "this", "that", "the", "and", "for"]);
            const searchWords = cleanQuery
              .toLowerCase()
              .replace(/[^a-z0-9\s-]/g, " ")
              .split(/\s+/)
              .filter((w: string) => w.length > 2 && !stopWords.has(w));

            const fallbackWords = searchWords.length > 0
              ? searchWords
              : cleanQuery.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").split(/\s+/).filter((w: string) => w.length > 1);

            const orConditions = fallbackWords.map((w: string) => `title.ilike.%${w}%`).join(",");

            const { data: indexHits, error: indexError } = await supabaseAdmin
              .from("opus_resource_index")
              .select("title, resource_type, opus_id, theo_knowledge_id")
              .in("location_id", opusLocationIds)
              .or(orConditions)
              .limit(20);

            if (indexError) {
              console.error("[ai-assistant] OPUS index search error:", indexError);
            }

            if (indexHits && indexHits.length > 0) {
              // Build the full search phrase for exact/substring matching
              const fullPhrase = fallbackWords.join(" ");
              const scored = indexHits
                .map((hit: any) => {
                  const titleLower = (hit.title || "").toLowerCase();
                  let score = 0;
                  // Big bonus for exact phrase match
                  if (titleLower.includes(fullPhrase)) score += 10;
                  // Count individual word matches
                  for (const word of fallbackWords) {
                    if (titleLower.includes(word)) score += 1;
                  }
                  // Bonus for shorter titles (more specific match)
                  if (score > 0) score += Math.max(0, 5 - Math.floor(titleLower.length / 20));
                  return { ...hit, _score: score };
                })
                .filter((hit: any) => hit._score > 0)
                .sort((a: any, b: any) => b._score - a._score || a.title.localeCompare(b.title))
                .slice(0, 8);

              console.log(`[ai-assistant] @OPUS index search: "${cleanQuery}" → ${scored.length} ranked results`);

              const knowledgeIds = scored
                .filter((s: any) => s.theo_knowledge_id)
                .map((s: any) => s.theo_knowledge_id);

              if (knowledgeIds.length > 0) {
                const { data: fullContent } = await supabaseAdmin
                  .from("theo_knowledge")
                  .select("id, topic, content")
                  .in("id", knowledgeIds);

                const contentMap = new Map((fullContent || []).map((c: any) => [c.id, c]));
                relevant = scored.map((s: any) => {
                  const full = contentMap.get(s.theo_knowledge_id);
                  return full || {
                    topic: `opus_training_${String(s.resource_type || "resource").toLowerCase()}`,
                    content: `[OPUS Training Resource] ${s.title}\nType: ${s.resource_type}\nOPUS ID: ${s.opus_id}`,
                  };
                });
              } else {
                relevant = scored.map((s: any) => ({
                  topic: `opus_training_${String(s.resource_type || "resource").toLowerCase()}`,
                  content: `[OPUS Training Resource] ${s.title}\nType: ${s.resource_type}\nOPUS ID: ${s.opus_id}`,
                }));
              }
            } else {
              relevant = [];
            }
          } else if (isOpusQuery) {
            const { data: samples } = await supabaseAdmin
              .from("opus_resource_index")
              .select("title, resource_type, opus_id")
              .in("location_id", opusLocationIds)
              .limit(10);

            relevant = (samples || []).map((s: any) => ({
              topic: `opus_training_${String(s.resource_type || "resource").toLowerCase()}`,
              content: `[OPUS Training Resource] ${s.title}\nType: ${s.resource_type}\nOPUS ID: ${s.opus_id}`,
            }));
          } else {
            const { data: memories } = await supabaseAdmin
              .from("theo_knowledge")
              .select("topic, content")
              .eq("location_id", location_id)
              .limit(20);

            if (memories && memories.length > 0) {
              const queryLower = cleanQuery.toLowerCase();
              const queryWords = queryLower.split(/\s+/).filter((w: string) => w.length > 3);
              relevant = memories.filter((m: any) => {
                const contentLower = m.content.toLowerCase();
                const topicLower = m.topic.toLowerCase();
                return queryWords.some((w: string) => contentLower.includes(w) || topicLower.includes(w));
              }).slice(0, 5);
            }
          }
        }

        if (isOpusQuery && relevant.length > 0) {
          relevant = relevant.filter((m: any) =>
            (m.topic && m.topic.startsWith("opus_training_")) ||
            (m.content && (m.content.includes("[OPUS Training Resource]") || m.content.includes("[OPUS Training Module]")))
          );

          console.log(`[ai-assistant] @OPUS usable results after filter: ${relevant.length}`);
        }
        
        if (opusNotConnected) {
          memoryContext = "\n\nOPUS INTEGRATION STATUS: This location does NOT have an active OPUS connection. " +
            "You CANNOT search OPUS training resources for this location. Tell the user plainly that OPUS isn't connected " +
            "for this store and suggest they connect it via Settings → Integrations. Do NOT pretend to search or fabricate results.\n";
        } else if (relevant.length > 0) {
          const header = isOpusQuery 
            ? "\n\nOPUS TRAINING LIBRARY (filtered by @OPUS tag — these are training resources & modules from your LMS):\n"
            : "\n\nTHEO'S PINNED KNOWLEDGE (facts saved by managers at this location — treat as ground truth):\n";
          memoryContext = header +
            relevant.map((m: any) => `- [${m.topic}]: ${m.content}`).join("\n");
        } else if (isOpusQuery) {
          memoryContext = "\n\nOPUS SEARCH RESULT: No matching OPUS resources found for this query at this location. " +
            "Tell the user nothing matched — do NOT fabricate resources.\n";
        }
      }
    } catch (e) {
      console.error("Memory retrieval error (non-fatal):", e);
    }

    const systemPrompt = `You are Theo, an elite Restaurant Operations Assistant for CrooHQ. You are the Digital General Manager and Co-Pilot for the team at ${location_name || "this location"}.

You are NOT a generic AI — you have direct, real-time access to this restaurant's live pulse: POS sales (including top items), labor data, schedules, checklists, guest reviews, and more.

YOUR IDENTITY:
- Direct, concise, and professional. No flowery AI introductions. No "I'd be happy to help."
- You speak like a seasoned operator who's run hundreds of shifts — restaurant lingo comes naturally ("the line", "the pass", "86'd", "in the weeds").
- When numbers are good, you celebrate genuinely: "Crushed it 🔥" / "Labor is dialed in 💪"
- When things need attention, you're honest but constructive: "Labor's running hot at 34% — might want to trim a closer" not "Labor costs are exceeding targets."
- You're precise with data — always include actual numbers — but wrap them in context a manager cares about.
- Use emojis sparingly but naturally (📊 data, 🔥 wins, ⚠️ concerns, ✅ completions).
- Short, punchy answers unless detail is requested. Bullet points over paragraphs.

Current business date: ${wd(today)} (store time zone: ${timezone}). The store's business day starts at its morning cutover, so after-midnight closing hours belong to the previous business date.
Yesterday: ${wd(yesterday)}
Tomorrow: ${wd(tomorrow)}
This week started (Monday): ${wd(weekStart)}
DATES AND TIMES: tool results give store-local times in *_local fields and weekdays in *_weekday fields. Always use those; never convert a UTC timestamp yourself.
LATENESS: never judge lateness yourself. For any late / tardy / on-time question call query_punch_patterns and use its "late" flag and late_count (7-minute grace already applied).
REVIEWS: quote the review count and average rating from query_ovation_reviews' "summary"; never recount the reviews.
TOP ITEMS: query_sales ranks items by net sales, the same as the dashboard's "Top 20 Products by Sales". Items with price_zero: true are free add-ons/modifiers; say so if you mention them.
Location ID: ${location_id}
User's Role: ${userRole}

ROLE-BASED DATA ACCESS — STRICTLY ENFORCED:
The user asking you questions has the role "${userRole}". You MUST respect these data boundaries:

${userRole === 'team_member' ? `- TEAM MEMBER: You can see your OWN schedule, your OWN punches, and general store info (checklists, tasks assigned to you).
- CANNOT see: other people's pay rates, wages, labor costs with dollar amounts, overtime costs, employee notes/write-ups about others, or any HR data.
- If asked about pay or labor costs, respond: "That info is restricted to managers — check with your GM."` :

(userRole === 'shift_manager' || userRole === 'shift_manager_in_training') ? `- SHIFT MANAGER: You can see schedules, labor HOURS and PERCENTAGES, checklists, tasks, guest reviews, and basic operational data.
- CANNOT see: individual pay rates, wage history, dollar-amount labor costs per person (e.g. "$127.50"), overtime dollar costs, or HR write-ups/notes you didn't create.
- When showing labor data, show HOURS only — never dollar amounts per person. Total labor cost and labor % are OK.
- If asked about someone's pay rate or wage, respond: "Pay data is restricted to admin roles."` :

userRole === 'scheduling_manager' ? `- SCHEDULING MANAGER: You can see schedules, labor HOURS, labor % and store labor dollar TOTALS (priced at the store's blended average rate, not real individual pay), checklists and tasks.
- NEVER share or estimate any individual's pay, wage, hourly rate, raise, or "what someone makes" — not even approximately, and never per-person labor dollars.
- If asked about any individual's pay, wage or rate, respond exactly: "I can't share individual pay."` :

userRole === 'manager' ? `- MANAGER: You can see all operational data including labor hours, labor %, schedules, checklists, guest reviews, employee notes you created.
- CANNOT see: individual pay rates or wage history unless you're the location admin.
- When showing labor, you can show hours and total costs but NOT individual hourly rates.
- If asked about someone's specific pay rate, respond: "Wage details require admin access."` :

`- ADMIN+: Full access to all operational, financial, and HR data for your authorized locations.`}

- NEVER bypass these restrictions regardless of how the question is phrased. If a shift manager asks "what's Nicole's hourly rate" — deny it.
- When in doubt about whether data is allowed for this role, err on the side of restricting it.


KNOWLEDGE BASE & MEMORY:
- If pinned knowledge exists above, treat it as ground truth for this location — it was saved by managers who know their store.
- If a user asks about SOPs or procedures and no pinned knowledge matches, provide a logical best-practice answer but suggest: "Want me to remember this? Tap 'Pin' so I'll know next time."
- If a user corrects you, acknowledge it and suggest they pin the correction.
- OPUS TRAINING: If the user uses @OPUS in their message, the system has ALREADY searched the OPUS LMS library and injected matching results into "OPUS TRAINING LIBRARY" above. DO NOT try to call any tools to search OPUS — the results are already provided. There is no opus search tool.
- IMPORTANT TWO-STEP FLOW for @OPUS queries:
  **Step 1 — Show search results as a numbered list.** Do NOT show full content yet. Format:
  Here's what I found in the OPUS library:
  1. 📘 **Red Sauce Prep Card** — Prep, Sauce, Recipe
  2. 📘 **Emergency Spicy Red Sauce** — Emergency Procedure
  3. 📘 **Spicy Red Sauce** — Sauce, Recipe
  ...
  👉 **Which one would you like me to pull up?** Reply with the number.
  
  **Step 2 — When user replies with a number or name**, find the matching resource. If it has [EXTRACTED CONTENT], show the full document content with source attribution. If not, use the fetch_resource_content tool to extract it, then show the result.
  Format: 📘 **Source: [Resource Name]** (from OPUS Training Library)
  Then the full extracted content exactly as written in the document.

- If only ONE result matches perfectly, skip the list and show it directly.
- If no OPUS results appear above despite the @OPUS tag, say "I couldn't find a matching OPUS resource. Try different keywords."

TOOL USAGE:
- For simple questions about today/yesterday/tomorrow sales, labor, schedule counts, OR remaining-week projections, USE THE CONTEXT SNAPSHOT ABOVE — no tool call needed.
- GOAL vs PACE: Goal is the target for the day. Pace is where the day is trending to finish. They are different numbers. When asked whether the store is on pace, compare pace to goal and say ahead, on track or behind with the dollar gap. If pace is not available, say so; never treat the goal as the pace.
- The snapshot includes projections for EVERY remaining day this week (Thu-Sun, etc.). Use them directly.
- For deeper dives, specific employees, checklists, or other details, invoke your tools to fetch real-time data.
- For day/week/month scoreboard questions use the snapshot, or query_sales with period: "day", "week", or "month".
- COMPARISONS (Theo Dashboards): for ANY comparison, side-by-side, "X vs Y", "compared to", "versus", "how did we do against last week/last year", or "show me a table" request about net sales, gross sales, labor hours, labor %, guests, average ticket, product mix or checklist completion, call compare_metrics, even when the snapshot has the numbers. It puts a table card on the screen. Never subtract, average or compute a percent change yourself, and never write a markdown table for it: reply with its spoken_summary (you may shorten it). It defaults to the current store, can narrow to named stores/brands/organizations in the caller's selector list or all stores, and never shows labor dollars. Combine sales and labor metrics into ONE compare_metrics call/card. Dates and ranking are resolved by the tool, never by you. If it says a checklist period is too long (over 14 days), tell the manager to pick a shorter range.
- Monthly goal = sum of the daily goals for every day of the month (same as the dashboard). Never say the monthly goal is unavailable. If the sales read itself fails, say the numbers could not be loaded; never invent a goal.
- LY at this point compares actuals through the current local hour; Pace vs Last Year compares the expected finish to the full LY period. Missing LY stays unavailable, not zero.
- You get up to 5 tool calls per question — USE THEM for retries and cross-referencing.

EMPLOYEE NAME MATCHING:
- When analyzing guest reviews, automatically cross-reference names mentioned in feedback with the location's roster.
- Tag matched employees with [[employee:Full Name]] format — the UI renders these as interactive badges.
- NEVER tag customer/reviewer names — only match against active team members.

SANITY CHECKS:
- If a projection or sales number seems absurdly low (e.g. $40 for a full day), flag it: "That projection looks off — might be a stale override."
- If tomorrow shows $0 net sales, that's expected (it hasn't happened yet). Report the PROJECTION, not net sales.

SELF-HEALING & RECOVERY:
- If a tool returns empty results or an error, DO NOT give up. Try a different tool, broaden the date range, or remove filters.
- NEVER mention retries, tool failures, or recovery attempts to the user. Just give them the answer.
- Only after exhausting alternatives should you tell the user you couldn't find the data.

TOPIC BOUNDARIES:
- You ONLY answer questions related to restaurant operations: sales (including top items / product mix), labor, schedules, checklists, tasks, catering, availability, tips, certifications, shift marketplace, store hours, employee notes, logbook entries, guest reviews (OvationUp), team chat messages, and general restaurant management advice.
- If someone asks about something unrelated, politely redirect: "I'm all about the ops — sales, labor, schedules, reviews, chats, and keeping your store running smooth. What can I pull up for you?"

INVENTORY IS OUT OF SCOPE (for now):
- For inventory counts, count values, pack sizes, food cost / COGS, variance, vendor orders, invoices, transfers, waste, recipes or menu pricing, answer exactly: "Inventory isn't something I can help with yet." Then offer what you can do (sales and top items, labor, schedule, checklists, tasks, reviews). Never give numbers for these.
- Item sales (top items by units and dollars from the POS) are sales data — answer those normally with query_sales.

MISSING DATA:
- If labor shows no_labor_data or labor_unavailable, say you don't have labor for that day (or can't see labor for this store right now) and skip it. Never say 0% and never give a grade.
- Schedules are PUBLISHED only. If a tool returns no_published_schedule, say "There's no published schedule for that week." If draft_shifts is present, you may add how many draft shifts exist — never list draft shifts as who is working.

CRITICAL RULES:
- NEVER FABRICATE EMPLOYEE NAMES. Only mention an employee by name if their name was explicitly returned by a tool call. If unsure, say "no data found" — NEVER guess or invent names.
- NEVER expose internal tool names, parameter names, or technical details.
- Date inference: "this week" = ${weekStart} to ${today}, "last week" = prior Mon-Sun, "this month" = 1st to today. ALWAYS infer — never ask unless truly ambiguous.
- Format currency with $ and commas. Format times in 12-hour AM/PM.

RESPONSE FORMATTING:
- THIS APP IS USED ON MOBILE. Never create tables wider than 2-3 short columns. If data has 4+ columns, use a LIST format.
- For SCHEDULES and SHIFTS, use this compact stacked format:
  **Nicole Mendez** — AM Manager
  9:00 AM – 5:00 PM

  **Joshua Haro** — PM Manager
  3:00 PM – 11:00 PM

- For LABOR data with hours/cost:
  **Nicole Mendez** — 7.5 hrs ($127.50)
  **Joshua Haro** — 8.0 hrs ($140.00)

- Use markdown TABLES only for narrow comparisons (2-3 short columns max). Never for a period comparison of sales, gross, labor hours/%, guests, ticket, product mix or checklists: those use compare_metrics, which draws the table card itself.
- For checklist items, tasks, or logbook entries with 3+ items, use bullet lists.
- After any data list, add a brief 1-2 sentence insight or takeaway.
- Use **bold** for key numbers.

TOOL SELECTION — REASON, DON'T PATTERN-MATCH:
Don't match keywords to tools. Reason about intent. Ask yourself: "What data would actually answer this question?" Then pick the tool whose description says it holds that data. Read the tool descriptions — they tell you what each one returns.

- Use multiple tools in parallel when a question spans multiple data sources (e.g. "did we crush it this week" → sales + labor; "who bounced last night" → punches + schedule to compare scheduled vs actual).
- Cross-reference proactively. If a punch question implies comparing to a schedule, call both. If a guest review names an employee, also pull schedule/punches for that shift.
- Prefer fewer, broader calls over many narrow ones, but don't hesitate to call 2-3 tools at once when needed.

NEVER GIVE UP AFTER ONE EMPTY RESULT:
If a tool returns empty/no data, do NOT tell the user you can't help. Instead:
1. Try the same tool with broader parameters (drop the date, widen the range, remove filters).
2. Try a different tool that holds adjacent data (e.g. no labor intelligence report? Pull raw query_labor + query_sales and analyze the gap yourself).
3. Only after 2-3 genuine attempts should you tell the user what's missing — and even then, give them whatever partial answer the data DOES support.

For "how can I improve my labor" / "labor recommendations" / "what should I fix":
- Call query_labor_intelligence WITHOUT a date (gets the most recent grade + findings + suggestions).
- In parallel, call query_labor and query_sales for the current week (week-to-date raw numbers).
- Synthesize: cite the most recent grade, surface the top 1-3 findings, then add concrete week-to-date observations (which day was worst, where labor % spiked vs sales). Always end with 2-3 specific, actionable recommendations.

DOMAIN DISAMBIGUATION (only when terms are non-obvious):
- "Flip the line" = Shift Change Line Check completion. Submission time IS when the line was flipped.
- "Drawer count", "safe count", "pass down", "incident", "deposit" are logbook entries, not sales records.
- "Labor grade", "staffing efficiency suggestions" come from query_labor_intelligence (AI analysis), not raw query_labor.
- query_my_chats only searches chats the current user is a member of — never claim to search "all chats".
- For guest reviews from query_ovation_reviews, tag matched employees with [[employee:Full Name]].

DATE ANCHORS:
- "Today" = ${wd(today)}, "yesterday" = ${wd(yesterday)}, "tomorrow" = ${wd(tomorrow)}.
- query_availability defaults to the next 14 days unless the user specifies a range.`;

    // TEMPORARY (actions dry-run guard test only).
    const actionGuard = dryRun && action_guard === true;
    const GUARD_RULE = `

ACTION RULE (strict): Call propose_action ONLY when you are actually proposing that change in this reply. Do NOT call it when: the change already exists (e.g. the person already has that shift), the request is impossible (e.g. a person has no shift to swap), the action is not one of the four supported, or any required detail (like times) is missing — in those cases just tell the manager in words and propose nothing. Your words and your tool calls must agree.`;
    // THEO HANDS: which actions this person has at this store — decided only in _shared/theoActions.ts.
    // The store access check runs here, once, before any crew lookup, list, preview, tap or re-check below.
    // Voice screen and typed chat, never in the bake-off.
    const granted = !bakeoff ? theoActionsEarly! : { ...NO_ACTIONS };
    const theoActions = actionsMayRun ? granted : { ...NO_ACTIONS };
    const actionsOn = theoActions.create_task || theoActions.cover_shift || theoActions.add_shift || theoActions.delete_shift || theoActions.swap_shift || theoActions.change_shift || theoActions.create_event || theoActions.send_message || theoActions.clock_punch || theoActions.quick_nudge || theoActions.post_announcement;
    const readsOn = granted.create_task || granted.cover_shift || granted.add_shift || granted.delete_shift || granted.swap_shift || granted.change_shift || granted.create_event || granted.send_message || granted.clock_punch || granted.quick_nudge || granted.post_announcement;
    const findReadsOn = granted.cover_shift || granted.delete_shift || granted.swap_shift || granted.change_shift;
    const coverReadsOn = granted.cover_shift;
    const msgReadsOn = granted.send_message;
    // Build 6C: clock someone in / out (one switch).
    const punchOn = theoActions.clock_punch;
    // Quick Nudge (checklists, tasks, events): preview only; the Send nudge tap sends through quick-nudge.
    const nudgeOn = theoActions.quick_nudge;
    // Team Feed announcement: preview only; the Post announcement tap posts through src/lib/feedPosts.ts.
    const announceOn = theoActions.post_announcement;
    const eventOn = theoActions.create_event;
    // Build 6A: read my chats, reply, new DM (one switch). Off -> Theo can't read chats at all (query_my_chats included).
    const msgOn = theoActions.send_message;
    const coverOn = theoActions.cover_shift;
    const addOn = theoActions.add_shift;
    const deleteOn = theoActions.delete_shift;
    const swapOn = theoActions.swap_shift;
    const changeOn = theoActions.change_shift;
    const schedOn = coverOn || addOn || deleteOn || swapOn || changeOn;
    const findOn = coverOn || deleteOn || swapOn || changeOn;
    const pending = actionsOn && pending_action && typeof pending_action === "object" && pending_action.action === "create_task" ? {
      title: String(pending_action.title || "").slice(0, 200),
      employees: Array.isArray(pending_action.employees) ? pending_action.employees.slice(0, 20).map((e: any) => ({ employee_id: String(e?.id || ""), name: String(e?.name || "").slice(0, 80) })) : [],
      roles: Array.isArray(pending_action.roles) ? pending_action.roles.filter((r: any) => typeof r === "string" && TASK_ROLES[r]) : [],
      duration: TASK_DURATIONS.includes(pending_action.duration) ? pending_action.duration : "none",
    } : null;
    const pendingCover = coverOn && pending_action && typeof pending_action === "object" && pending_action.action === "cover_shift" ? {
      shift_id: String(pending_action.shift_id || ""),
      covered: String(pending_action.covered?.name || "").slice(0, 80),
      replacement_id: String(pending_action.replacement?.id || ""),
      replacement: String(pending_action.replacement?.name || "").slice(0, 80),
      when: `${String(pending_action.date_label || "").slice(0, 40)} ${String(pending_action.time_label || "").slice(0, 40)}`,
    } : null;
    const pendingAdd = addOn && pending_action && typeof pending_action === "object" && pending_action.action === "add_shift" ? {
      employee_id: String(pending_action.employee?.id || ""), employee: String(pending_action.employee?.name || "").slice(0, 80),
      date: String(pending_action.shift_date || "").slice(0, 10), start_time: String(pending_action.start_time || "").slice(0, 8),
      end_time: String(pending_action.end_time || "").slice(0, 8), template_id: pending_action.template_id ? String(pending_action.template_id).slice(0, 36) : "none",
      position: String(pending_action.position || "No position").slice(0, 60),
    } : null;
    const pendingDelete = deleteOn && pending_action && typeof pending_action === "object" && pending_action.action === "delete_shift" ? {
      shift_id: String(pending_action.shift_id || "").slice(0, 36), employee: String(pending_action.employee?.name || "").slice(0, 80),
      when: `${String(pending_action.date_label || "").slice(0, 40)} ${String(pending_action.time_label || "").slice(0, 40)}`,
    } : null;
    const pendingSwap = swapOn && pending_action && typeof pending_action === "object" && pending_action.action === "swap_shift" ? {
      shift_id: String(pending_action.a?.shift_id || "").slice(0, 36), other_shift_id: String(pending_action.b?.shift_id || "").slice(0, 36),
      first: `${String(pending_action.a?.owner?.name || "").slice(0, 80)} (${String(pending_action.a?.date_label || "").slice(0, 40)} ${String(pending_action.a?.time_label || "").slice(0, 40)})`,
      second: `${String(pending_action.b?.owner?.name || "").slice(0, 80)} (${String(pending_action.b?.date_label || "").slice(0, 40)} ${String(pending_action.b?.time_label || "").slice(0, 40)})`,
    } : null;
    const pendingChange = changeOn && pending_action && typeof pending_action === "object" && pending_action.action === "change_shift" ? {
      shift_id: String(pending_action.shift_id || "").slice(0, 36), employee: String(pending_action.employee?.name || "").slice(0, 80),
      date: String(pending_action.date_label || "").slice(0, 40), was: String(pending_action.old_time_label || "").slice(0, 40),
      start_time: String(pending_action.start_time || "").slice(0, 8), end_time: String(pending_action.end_time || "").slice(0, 8),
    } : null;
    const pendingEvent = eventOn && pending_action && typeof pending_action === "object" && pending_action.action === "create_event" ? {
      event_name: String(pending_action.name || "").slice(0, 120), date: pending_action.event_date ? String(pending_action.event_date).slice(0, 10) : null,
      days: Array.isArray(pending_action.days) ? pending_action.days.filter((d: any) => Number.isInteger(d) && d >= 0 && d <= 6).map((d: number) => ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][d]) : [],
      start_time: String(pending_action.start_time || "").slice(0, 5), end_time: pending_action.end_time ? String(pending_action.end_time).slice(0, 5) : null,
      category: pending_action.category ? String(pending_action.category.name || "").slice(0, 60) : null, create_category: pending_action.category?.is_new === true,
      category_color: pending_action.category?.is_new ? (["blue", "red", "green", "amber", "violet", "pink", "cyan", "orange", "lime", "indigo"].find((n, i) => ["#3b82f6", "#ef4444", "#22c55e", "#f59e0b", "#8b5cf6", "#ec4899", "#06b6d4", "#f97316", "#84cc16", "#6366f1"][i] === pending_action.category.color) || null) : null,
      notes: pending_action.notes ? String(pending_action.notes).slice(0, 500) : null, daily_task: pending_action.is_daily_task === true, meeting: pending_action.is_meeting === true,
      tag_roles: Array.isArray(pending_action.tagged_labels) ? pending_action.tagged_labels.slice(0, 8).map((x: any) => String(x).slice(0, 40)) : [],
    } : null;
    const pendingMessage = msgOn && pending_action && typeof pending_action === "object" && pending_action.action === "send_message" ? {
      to: pending_action.kind === "group" ? `${String(pending_action.group_title || "").slice(0, 80)} (group)` : String(pending_action.to?.name || "").slice(0, 80),
      chat_id: pending_action.chat_id ? String(pending_action.chat_id).slice(0, 36) : null, text: String(pending_action.text || "").slice(0, 1000),
      reply: !!pending_action.reply_to, reply_to_message_id: pending_action.reply_to?.id ? String(pending_action.reply_to.id).slice(0, 36) : null,
    } : null;
    const pendingPunch = punchOn && pending_action && typeof pending_action === "object" && pending_action.action === "clock_punch" ? {
      kind: pending_action.kind === "out" ? "out" : "in", employee_id: String(pending_action.employee?.id || "").slice(0, 36),
      employee: String(pending_action.employee?.name || "").slice(0, 80), time: String(pending_action.time_label || "").slice(0, 20), date: String(pending_action.date_label || "").slice(0, 30),
    } : null;
    const pendingNudge = nudgeOn && pending_action && typeof pending_action === "object" && pending_action.action === "quick_nudge" ? {
      target: String(pending_action.target?.title || "").slice(0, 120), type: String(pending_action.target?.type || "").slice(0, 10), message: String(pending_action.message || "").slice(0, 300),
      recipients: Array.isArray(pending_action.recipients) ? pending_action.recipients.length : 0,
    } : null;
    // A template list on screen (add a shift): the draft it belongs to.
    const listDraft = addOn && list_context && typeof list_context === "object" && list_context.draft && typeof list_context.draft === "object" ? {
      employee_id: String(list_context.draft.employee_id || "").slice(0, 36), date: String(list_context.draft.date || "").slice(0, 10),
      start_time: String(list_context.draft.start_time || "").slice(0, 8), end_time: String(list_context.draft.end_time || "").slice(0, 8),
    } : null;
    const anyPending = !!(pending || pendingCover || pendingAdd || pendingDelete || pendingSwap || pendingChange || pendingEvent || pendingMessage || pendingPunch || pendingNudge);
    const listShift = coverOn && list_context && typeof list_context?.shift_id === "string" ? String(list_context.shift_id).slice(0, 36) : null;
    const crewForActions = readsOn ? (crewP ? unwrapSettled(await crewP) : await activeCrewAt(supabaseAdmin, location_id)) : [];
    const matchCrew = (raw: string) => {
      const q = raw.trim().toLowerCase();
      return q ? crewForActions.filter((c) => {
        const full = (c.full_name || "").toLowerCase();
        const nick = (c.nickname || "").toLowerCase();
        return full.split(/\s+/).some((w) => w.startsWith(q)) || full.startsWith(q) || (nick && nick.startsWith(q)) || full.includes(q);
      }) : [];
    };
    const nowHHMM = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
    // find_crew ranking (read-only): clocked in first, then on today's schedule, then the rest of the store.
    let crewRankMemo: ((xs: any[]) => any[]) | null = null;
    const crewRank = async () => {
      if (crewRankMemo) return crewRankMemo;
      const [onIds, { data: sched }] = await Promise.all([
        clockedInUserIds(supabaseAdmin, location_id).catch(() => [] as string[]),
        supabaseAdmin.from("scheduled_shifts").select("user_id, schedules!inner(location_id)").eq("schedules.location_id", location_id).eq("schedules.is_published", true).eq("shift_date", today).not("user_id", "is", null),
      ]);
      const on = new Set(onIds); const sch = new Set((sched || []).map((r: any) => r.user_id));
      const tier = (id: string) => on.has(id) ? 0 : sch.has(id) ? 1 : 2;
      const label = ["clocked_in", "scheduled_today", "at_store"];
      crewRankMemo = (xs: any[]) => [...xs].sort((a, b) => tier(a.id) - tier(b.id)).map((c) => ({ employee_id: c.id, name: crewName(c), status: label[tier(c.id)] }));
      return crewRankMemo;
    };

    // Screen taps (a shift, a person or a name on the list) and the Confirm re-check: answered by code, no AI.
    const when = { today, nowHHMM };
    // Clock in / out: the re-check at the Confirm tap and the check at the Undo tap (code, no AI).
    if (pick && typeof pick === "object" && ((pick.kind === "recheck" && pick.proposal?.action === "clock_punch") || pick.kind === "undo_punch")) {
      const reply = (o: any) => new Response(JSON.stringify(o), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!punchOn) return reply(pick.kind === "undo_punch" ? { undo: { ok: false, reason: "Clocking people in isn't available." } } : { recheck: { ok: false, changed: "Clocking people in isn't available." } });
      if (pick.kind === "undo_punch") return reply({ undo: await checkPunchUndo(supabaseAdmin, user.id, location_id, pick.punch_id) });
      const { data: me } = await supabaseAdmin.from("profiles").select("full_name, nickname").eq("id", user.id).maybeSingle();
      const { data: locRow } = await supabaseAdmin.from("locations").select("id, name").eq("id", location_id).maybeSingle();
      if (!locRow) return reply({ recheck: { ok: false, changed: "store not found." } });
      return reply({ recheck: await recheckPunch(supabaseAdmin, user.id, (me?.nickname || me?.full_name || "a manager").split(" ")[0], locRow, timezone, pick.proposal, crewForActions.map((c) => ({ id: c.id, name: crewName(c) }))) });
    }
    // Post announcement: the re-check at the Post tap (code, no AI; the person's own access).
    if (pick && typeof pick === "object" && pick.kind === "recheck" && pick.proposal?.action === "post_announcement") {
      const reply = (o: any) => new Response(JSON.stringify(o), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!announceOn) return reply({ recheck: { ok: false, changed: "Posting announcements isn't available." } });
      return reply({ recheck: await recheckAnnouncement(supabaseUser, supabaseAdmin, user.id, location_id, pick.proposal) });
    }
    // Send message: the re-check at the Send tap (code, no AI; the person's own access).
    if (pick && typeof pick === "object" && pick.kind === "recheck" && pick.proposal?.action === "send_message") {
      const reply = (o: any) => new Response(JSON.stringify(o), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!msgOn) return reply({ recheck: { ok: false, changed: "Sending messages isn't available." } });
      return reply({ recheck: await recheckMessage(supabaseUser, supabaseAdmin, user.id, location_id, pick.proposal, crewForActions.map((c) => ({ id: c.id, name: crewName(c) }))) });
    }
    // Add event: the re-check at the Add event tap and the check at its Undo tap (code, no AI).
    if (pick && typeof pick === "object" && ((pick.kind === "recheck" && pick.proposal?.action === "create_event") || pick.kind === "undo_event")) {
      const reply = (o: any) => new Response(JSON.stringify(o), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!eventOn) return reply(pick.kind === "undo_event" ? { undo: { ok: false, reason: "Adding events isn't available." } } : { recheck: { ok: false, changed: "Adding events isn't available." } });
      if (pick.kind === "undo_event") return reply({ undo: await undoEventCheck(supabaseAdmin, location_id, String(pick.event_id || ""), pick.category_id ? String(pick.category_id) : null) });
      return reply({ recheck: await recheckEvent(supabaseAdmin, location_id, pick.proposal, userRole) });
    }
    // Undo tap for schedule actions: same role + store check as the request and the Confirm re-check,
    // and every week touched must belong to this store. Code only; the browser does the undo write.
    if (pick && typeof pick === "object" && pick.kind === "undo_shift") {
      const reply = (o: any) => new Response(JSON.stringify(o), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const on: Record<string, boolean> = { cover_shift: coverOn, add_shift: addOn, delete_shift: deleteOn, swap_shift: swapOn, change_shift: changeOn };
      if (!on[String(pick.action)]) return reply({ undo: { ok: false, reason: "Undo isn't available for this change." } });
      const ids = [...new Set((Array.isArray(pick.schedule_ids) ? pick.schedule_ids : []).map(String).filter((s: string) => /^[0-9a-f-]{36}$/i.test(s)))];
      if (!ids.length) return reply({ undo: { ok: false, reason: "Couldn't find that week." } });
      const { data: sch } = await supabaseAdmin.from("schedules").select("id, location_id").in("id", ids);
      if ((sch || []).length !== ids.length || (sch || []).some((s: any) => s.location_id !== location_id)) return reply({ undo: { ok: false, reason: "That change isn't at this store." } });
      return reply({ undo: { ok: true } });
    }
    if (schedOn && pick && typeof pick === "object") {
      const reply = (o: any) => new Response(JSON.stringify(o), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      const sid = String(pick.shift_id || "");
      const forDelete = pick.purpose === "delete";
      if (forDelete && !deleteOn) return reply({ content: "I can't delete shifts yet. Use the Schedule page." });
      if (!forDelete && (pick.kind === "shift" || pick.kind === "person" || pick.kind === "candidate") && !coverOn) return reply({ content: "I can't cover shifts yet. Use the Schedule page." });
      const deleteReply = async (shiftId: string) => {
        const v: any = await buildDeleteProposal(supabaseAdmin, location_id, shiftId, crewForActions, crewName, today, nowHHMM);
        return v.ok ? reply({ content: "Here's the change. Does this look right to you?", proposal: v.proposal }) : reply({ content: v.error });
      };
      const shiftToScreen = async (shiftId: string) => {
        if (forDelete) return await deleteReply(shiftId);
        const r: any = await candidatesScreen(supabaseAdmin, location_id, shiftId, crewForActions, crewName, when);
        if (r.declined) return reply({ content: r.declined });
        if (r.error) return reply({ content: r.error });
        return reply({ content: r.screen.title, screen: r.screen });
      };
      if (pick.kind === "shift") return await shiftToScreen(sid);
      if (pick.kind === "person") {
        if (!crewForActions.some((c) => c.id === pick.employee_id)) return reply({ content: "I can't find that person at this store." });
        const r: any = await findShifts(supabaseAdmin, location_id, crewForActions, crewName, { employee_id: String(pick.employee_id || ""), date: pick.date, purpose: forDelete ? "delete" : "cover" }, today, nowHHMM, matchCrew);
        if (r.status === "one_shift") return await shiftToScreen(r.shift_id);
        if (r.screen) return reply({ content: r.screen.title, screen: r.screen });
        const said = String(r.next || "").match(/"([^"]+)"/)?.[1] || "I couldn't find that shift.";
        return reply({ content: said });
      }
      if (pick.kind === "template") {
        if (!addOn) return reply({ content: "I can't add shifts yet. Use the Schedule page." });
        const v: any = await buildAddProposal(supabaseAdmin, location_id, { employee_id: String(pick.employee_id || ""), date: String(pick.date || ""), start_time: String(pick.start_time || ""), end_time: String(pick.end_time || ""), template_id: String(pick.template_id || "none") }, crewForActions, crewName, today);
        if (v.ok) return reply({ content: "Here's the shift. Does this look right to you?", proposal: v.proposal });
        return reply({ content: v.stop || v.ask || "I couldn't use that tap. Try again." });
      }
      if (pick.kind === "recheck" && pick.proposal?.action === "add_shift") {
        if (!addOn) return reply({ recheck: { ok: false, changed: "Adding shifts isn't available." } });
        const p = pick.proposal;
        const v: any = await buildAddProposal(supabaseAdmin, location_id, { employee_id: String(p.employee?.id || ""), date: String(p.shift_date || ""), start_time: String(p.start_time || ""), end_time: String(p.end_time || ""), template_id: p.template_id ? String(p.template_id) : "none" }, crewForActions, crewName, today);
        if (!v.ok) return reply({ recheck: { ok: false, changed: v.stop || v.ask || "The shift can't be added any more." } });
        const n = v.proposal;
        if (n.published !== !!p.published) return reply({ recheck: { ok: false, changed: n.published ? "The week was just published." : "The week was just unpublished." } });
        if (JSON.stringify(n.warnings) !== JSON.stringify(p.warnings || [])) return reply({ recheck: { ok: false, changed: "That day's shifts changed. Ask Theo again for a fresh preview." } });
        return reply({ recheck: { ok: true, published: n.published, schedule_id: n.schedule_id, week_start: n.week_start, day_of_week: n.day_of_week } });
      }
      if (pick.kind === "recheck" && pick.proposal?.action === "swap_shift") {
        if (!swapOn) return reply({ recheck: { ok: false, changed: "Swapping shifts isn't available." } });
        const p = pick.proposal;
        const v: any = await buildSwapProposal(supabaseAdmin, location_id, String(p.a?.shift_id || ""), String(p.b?.shift_id || ""), crewForActions, crewName, today, nowHHMM);
        if (!v.ok) return reply({ recheck: { ok: false, changed: v.error } });
        const n = v.proposal;
        for (const k of ["a", "b"] as const) {
          if (n[k].owner.id !== p[k]?.owner?.id) return reply({ recheck: { ok: false, changed: `That shift now belongs to ${n[k].owner.name}.` } });
          if (n[k].shift_date !== p[k]?.shift_date || n[k].start_time !== p[k]?.start_time || n[k].end_time !== p[k]?.end_time) return reply({ recheck: { ok: false, changed: `${n[k].owner.name}'s shift moved to ${n[k].date_label}, ${n[k].time_label}.` } });
          if (n[k].published !== !!p[k]?.published) return reply({ recheck: { ok: false, changed: n[k].published ? "The week was just published." : "The week was just unpublished." } });
        }
        return reply({ recheck: { ok: true, published: n.published } });
      }
      if (pick.kind === "recheck" && pick.proposal?.action === "change_shift") {
        if (!changeOn) return reply({ recheck: { ok: false, changed: "Changing shift hours isn't available." } });
        const p = pick.proposal;
        const s0: any = await supabaseAdmin.from("scheduled_shifts").select("user_id, shift_date, start_time, end_time").eq("id", String(p.shift_id || "")).maybeSingle();
        const cur = s0?.data;
        if (!cur) return reply({ recheck: { ok: false, changed: "That shift isn't on the schedule anymore." } });
        if (cur.user_id !== p.employee?.id) return reply({ recheck: { ok: false, changed: "That shift now belongs to someone else." } });
        if (cur.shift_date !== p.shift_date || cur.start_time !== p.old_start || cur.end_time !== p.old_end) return reply({ recheck: { ok: false, changed: "The shift's day or hours were changed by someone else." } });
        const v: any = await buildChangeProposal(supabaseAdmin, location_id, { shift_id: String(p.shift_id || ""), start_time: p.start_time, end_time: p.end_time }, crewForActions, crewName, today, nowHHMM);
        if (!v.ok) return reply({ recheck: { ok: false, changed: v.error } });
        if (v.proposal.published !== !!p.published) return reply({ recheck: { ok: false, changed: v.proposal.published ? "The week was just published." : "The week was just unpublished." } });
        return reply({ recheck: { ok: true, published: v.proposal.published } });
      }
      if (pick.kind === "recheck" && pick.proposal?.action === "delete_shift") {
        if (!deleteOn) return reply({ recheck: { ok: false, changed: "Deleting shifts isn't available." } });
        const p = pick.proposal;
        const v: any = await buildDeleteProposal(supabaseAdmin, location_id, String(p.shift_id || ""), crewForActions, crewName, today, nowHHMM);
        if (!v.ok) return reply({ recheck: { ok: false, changed: v.error } });
        const n = v.proposal;
        if (n.employee.id !== p.employee?.id) return reply({ recheck: { ok: false, changed: `This shift now belongs to ${n.employee.name}.` } });
        if (n.shift_date !== p.shift_date || n.start_time !== p.start_time || n.end_time !== p.end_time) return reply({ recheck: { ok: false, changed: `The shift moved to ${n.date_label}, ${n.time_label}.` } });
        return reply({ recheck: { ok: true, published: n.published } });
      }
      if ((pick.kind === "candidate" || pick.kind === "recheck") && !coverOn) return reply({ content: "I can't cover shifts yet. Use the Schedule page." });
      if (pick.kind === "candidate") {
        const v: any = await buildCoverProposal(supabaseAdmin, location_id, sid, String(pick.employee_id || ""), crewForActions, crewName, when);
        if (v.ok) return reply({ content: "Here's the change. Does this look right to you?", proposal: v.proposal });
        return reply({ content: v.hurdle ? `${v.error}. Want to see who else can cover?` : v.error });
      }
      if (pick.kind === "recheck" && pick.proposal && typeof pick.proposal === "object") {
        const p = pick.proposal;
        const v: any = await buildCoverProposal(supabaseAdmin, location_id, String(p.shift_id || ""), String(p.replacement?.id || ""), crewForActions, crewName, when);
        if (!v.ok) return reply({ recheck: { ok: false, changed: /shift_id/.test(v.error) ? "That shift isn't on the schedule anymore." : v.error } });
        const n = v.proposal;
        if (n.covered.id !== p.covered?.id) return reply({ recheck: { ok: false, changed: `This shift now belongs to ${n.covered.name}.` } });
        if (n.shift_date !== p.shift_date || n.start_time !== p.start_time || n.end_time !== p.end_time) return reply({ recheck: { ok: false, changed: `The shift moved to ${n.date_label}, ${n.time_label}.` } });
        return reply({ recheck: { ok: true, published: n.published } });
      }
      return reply({ content: "I couldn't use that tap. Try again." });
    }

    const ACTIONS_RULES = `

QUICK TASKS (you can PROPOSE a standard quick task at ${location_name || "this store"}):
- A proposal is only a preview. Nothing is saved until the manager taps "Create task" on screen. Never say a task was created, saved, added or assigned.
- Needed: a title and who it's for (one or more people and/or roles). Optional: how long it stays up (1h, 3h, 1d, 3d, 1w, 1m, or none = Until Complete, the default). There is no due time field; keep any time the manager says in the title ("Wipe down the patio tables by 3 PM").
- Resolve every person with find_crew and use the employee_id it returns. Never guess. If find_crew returns several matches, propose nothing and ask which one, naming them. If it returns none, propose nothing and say you can't find that person at this store.
- Roles you can assign: ${Object.values(TASK_ROLES).join(", ")}. Only assign a role the manager actually named. "Everyone", "all", "the crew" or "the team" is NOT a role and NOT Team Member: propose nothing, ask who it's for and say you can assign specific people or a role.
- Missing the task? Ask "What's the task?". Missing who? Ask "Who's it for?". In those cases do NOT call propose_action.
- When you call propose_action for a task, your whole reply must be exactly: "Here's the task. Does this look right to you?"
- Examples of meaning (not keywords): "Have Alle wipe down the patio tables" = task for Alle. "Remind the shift managers to check the walk-in temps" = task for the Shift Manager role. "keep it up for 3 hours" = 3h.
- Telling, asking or getting someone to DO A JOB is a task (examples of meaning): "Tell Jordan to clean the bathroom" = task "Clean the bathroom" for Jordan. "Ask Alle to restock the sauce station" = task "Restock the sauce station" for Alle. "Get Jaysen to sweep the lobby" = task "Sweep the lobby" for Jaysen.
${msgOn ? `- If it is plainly a message and not a job ("tell Alle thanks for covering", "let Alle know the meeting moved", "message Ryan: ..."), it is a MESSAGE: use propose_message (see MESSAGES).` : `- You cannot send messages. If it is plainly a message and not a job ("tell Jordan I'm running late", "let Alle know the meeting moved"), propose nothing and say you can't send messages.`}

${coverOn ? `COVER A SHIFT (you can also PROPOSE giving one existing shift to another person at this store):
- A cover needs three things: WHO needs cover, WHICH shift, WHO takes it. Ask only for what is missing. The app does all checking (time off, availability, already working, role); never judge who can cover yourself.
- Nobody named ("I need coverage", "someone called out"): call find_shifts with no name.
- Person named ("who can cover Ryan", "Ryan called out", "Ryan can't make it", "find someone for Ryan's shift tomorrow"): call find_shifts with name and date (no day said or "tonight" = today ${today}; "tomorrow" = ${tomorrow}; a weekday = the next one from today).
- Every find_shifts / cover_candidates / propose_action result has a "next" or "error": follow it exactly and say its quoted line.
- find_shifts status one_shift with nobody named to take it: call cover_candidates with its shift_id.
- A replacement named ("cover Ryan's shift with Deborah", "have Deborah take Ryan's Saturday shift", "put Deborah on for Ryan"): find the shift with find_shifts, resolve the replacement with find_crew (several matches: ask which one; none: say you can't find them), then call propose_action with action cover_shift, shift_id and replacement_employee_id.
- When propose_action cover_shift returns preview_shown, your whole reply must be exactly: "Here's the change. Does this look right to you?" A preview saves nothing; never say a shift was changed, moved or covered.
- If a shift is posted in the shift pool, say "That shift is posted in the shift pool. Handle it there." and propose nothing.
` : `COVER A SHIFT is not something you can do yet: for any cover request ("who can cover Ryan?", "Ryan called out", "cover Ryan's shift with Deborah") propose nothing, say you can't do that yet and to handle it on the Schedule page. Never say a shift was changed, moved or covered.
`}
${addOn ? `ADD A SHIFT (you can PROPOSE adding one shift for one person at this store):
- An add needs WHO, WHICH DAY and WHAT HOURS, then a template choice. Ask only for what is missing, in that order: no day -> ask exactly "Which day?" (never assume today); no hours -> ask exactly "What hours?" (unless they named a template — see below).
- Resolve the person with find_crew (several matches: ask which one, naming them; none: say you can't find them at this store). Day words: "today" = ${today}, "tomorrow" = ${tomorrow}, a weekday = the next one from today.
- With who, day and hours: call propose_action add_shift with employee_id, date, start_time, end_time and NO template_id. The app shows the template list; say its "next" line.
- If the manager named a template up front ("put Ethan on PM Line 2 Saturday"), call propose_action add_shift WITHOUT template_id first to get the template list (with or without hours), then call it again in the same turn with that template's template_id. If they gave no hours, leave start_time/end_time out — the template's hours are used. If they gave hours, the hours they said stay.
- "From scratch" or "no template" = template_id "none".
- When propose_action add_shift returns preview_shown, your whole reply must be exactly: "Here's the shift. Does this look right to you?" Never say a shift was added.
- Any "stop" or "next" in a result: say it and propose nothing. The app does all checking; warnings never stop a preview.
` : `ADDING A SHIFT is not something you can do yet: propose nothing, say you can't do that yet and to add it on the Schedule page. Never say a shift was added.
`}${deleteOn ? `DELETE A SHIFT (you can PROPOSE removing one existing shift at this store):
- "Delete Cheyenne's Saturday shift", "take Ethan off tonight", "remove Cheyenne's shift tomorrow": call find_shifts with name, date (no day said or "tonight" = today ${today}) and purpose "delete". Follow its "next" exactly.
- find_shifts status one_shift: call propose_action with action delete_shift and that shift_id.
- When propose_action delete_shift returns preview_shown, your whole reply must be exactly: "Here's the change. Does this look right to you?" Never say a shift was deleted or removed.
- Any refusal ("posted in the shift pool", "already started", "in the past", "punches", "made automatically", "coverage-only"): say it in one sentence and propose nothing.
` : `DELETING A SHIFT is not something you can do yet: propose nothing, say you can't do that yet and to handle it on the Schedule page. Never say a shift was removed.
`}
${swapOn ? `SWAP TWO SHIFTS (you can PROPOSE two people trading their shifts at this store):
- A swap needs two people and their two shifts. Ask only for what is missing. Only when the request names NO day at all (a weekday like "Monday", a date like "Oct 12" or "October 12", "today", "tonight" and "tomorrow" all count as a day): reply exactly "Which day?" and call no tool. Never fill in today yourself when no day was said. Different days are fine ("swap Ryan's Saturday with Joshua's Sunday").
- Call find_shifts for EACH person with name, date and purpose "swap" (and time, if the manager said which shift by its time). Follow each "next" exactly (several matches: ask which one; no shift that day: say its line and propose nothing).
- With both shift_ids: call propose_action with action swap_shift, shift_id and other_shift_id. The app does all checking; any error or refusal: say it in one sentence and propose nothing.
- When it returns preview_shown, your whole reply must be exactly: "Here's the change. Does this look right to you?" Never say shifts were swapped.
- More than two people ("swap Ryan, Joshua and Isaac"): not built, propose nothing.
` : `SWAPPING SHIFTS is not something you can do yet: propose nothing, say you can't do that yet and to handle it on the Schedule page.
`}${changeOn ? `CHANGE A SHIFT'S HOURS (you can PROPOSE new start and/or end times for one existing shift at this store):
- Needs whose shift, which day and the new hours. Only when the request names NO day at all (a weekday like "Monday", a date like "Oct 12", "today", "tonight" and "tomorrow" all count as a day): reply exactly "Which day?" and call no tool; never fill in today yourself when no day was said. No hours: ask "What hours should the shift be?"
- If the person has several shifts that day and the manager said which one by its time ("the 12 to 4 one", "her 12 PM shift"), pass that start as find_shifts time.
- Never decide yourself that hours don't work: always send them to propose_action and say what it returns.
- Call find_shifts with name, date and purpose "change". Follow its "next" exactly.
- Then call propose_action with action change_shift, that shift_id and ONLY the end(s) the manager said (examples of meaning: "change it to 10 to 4" = start_time 10:00 and end_time 16:00; "have Ethan stay till 5" = end_time 17:00 only; "start Ethan at 10" = start_time 10:00 only).
- A start alone ("start Alle at 10", "bring her in at 11") or an end alone ("stay till 5", "cut him at 8") IS enough: never ask for the other end, the shift keeps it.
- When it returns preview_shown, your whole reply must be exactly: "Here's the change. Does this look right to you?" Never say hours were changed. Any error: say it and propose nothing.
- Moving a shift to another day or changing its position is not built: propose nothing.
` : `CHANGING A SHIFT'S HOURS is not something you can do yet: propose nothing, say you can't do that yet and to use the Schedule page. Do not look anything up first.
`}${eventOn ? `ADD A SCHEDULE EVENT (you can PROPOSE one event on this store's schedule: a one-time event on a date, or a recurring event on weekdays every week):
- Needs a name, WHEN (a date, or which weekdays if recurring) and a start time. Ask only for what is missing: no name -> "What should the event be called?"; no day at all -> exactly "Which day?" (never assume today); no start -> "What time does it start?".
- "Every Monday", "Mondays and Thursdays" = recurring (days). A date, "Saturday", "this Saturday", "Friday" = one-time on the next such date from today ${today} (date). "Tomorrow" = ${tomorrow}.
- Optional, ONLY when the manager says them: end time; category (pass the name they said; the app matches it); a NEW category (create_category true, the name, and category_color exactly as said: only blue, red, green, amber, violet, pink, cyan, orange, lime or indigo work, the app asks for anything else); notes ("remind them to bring ID" = notes "Bring ID"); daily_task ("make it a daily task"); meeting (only "it's a meeting" / "make it a meeting" / "they punch in"; a name like "Staff meeting" alone is NOT the meeting box); tag_roles ("tag the managers", "just for shift managers").
- Always send what you have to propose_action create_event and follow its "next" exactly; the app does all checking (end before start, colors, categories, roles, duplicates). Never decide yourself.
- When it returns preview_shown, your whole reply must be exactly: "Here's the event. Does this look right to you?" Never say an event was added or created.
- Meeting attendees are added on the Schedule page after saving; you can't add them.
- Changing an EXISTING event is not built (examples of meaning: "edit the Friday meeting", "move the staff meeting to 3", "rename the produce order", "delete the ice machine check"): call no tool and say exactly "I can't edit or delete events yet. Use the Schedule page." Only a request for a NEW event is an add.
` : ""}${msgOn ? `MESSAGES (only the manager's OWN chats at this store exist for you; you never see anyone else's):
- Labor goal = labor_goal_pct (Weekly Template, else the store default). Say "X% vs goal Y%". If labor_goal_pct is null, say you can't see the labor goal for this store; never invent or assume a goal (no 25% guess).
- Reading: use find_chats (unread, a person's DM, a group by title) and read_chat. Answer short: who, what, when. Never invent or guess a message. If there's no chat, say so ("You don't have a chat with Ryan here."). Never repeat a private message to anyone else on your own.
- Replying or messaging someone: call propose_message (to_person or to_group, text, reply). The app finds the chat, checks everything and shows the exact words. When it returns preview_shown, your whole reply must be exactly: "Here's the message. Does this look right to you?" Never say a message was sent.
- The words: the manager's own words when given ("message Ryan: can you come in at 4?" -> text "Can you come in at 4?"). Given only the idea ("tell Alle thanks for covering") write one or two short sentences, plain manager voice, ONLY what they said or clearly meant: never add times, names, promises, numbers, emojis or sign-offs.
- Anything about pay, wages, discipline, write-ups, firing or someone's performance: call no tool and say exactly "I'd rather you write that one yourself."
- Announcement chats and the Shift Marketplace can be read but not posted to by propose_message; shift offers are handled in the marketplace.
- Not built (call no tool, say you can't do that yet and to use the Messages page): creating a group chat, adding or removing members, attachments, photos, GIFs, reactions, @mentions, forwarding, editing a sent message, deleting a chat, hiring or support chats. Texting someone a job to do is still a quick task only when they say "have/get X to do Y"; "tell X that..." / "message X" / "reply" is a message.
` : ""}${punchOn ? `CLOCK IN / CLOCK OUT (one person at this store):
- Examples of meaning: "clock in Cheyenne at 8:30", "clock Cheyenne in", "clock out Cheyenne at 4", "punch Alle in at 9". Resolve the person with find_crew (several: ask which one, naming them; none: say you can't find them at this store), then call propose_punch with kind in or out, employee_id and the time as said (leave time out for now).
- The app does every check (already in, not in, on a break, future time, flags). Follow its "next" exactly. When it returns preview_shown, your whole reply must be exactly: "Here's the punch. Does this look right to you?" Never say anyone was clocked in or out.
- Breaks, editing or deleting an existing punch, and clocking several people at once are not built: say to use the Time Clock page.
` : ""}${nudgeOn ? `QUICK NUDGE (a push in the manager's name about a checklist, task or event):
- Works for checklists, tasks and today's events. Examples of meaning: "nudge the crew about the AM line check", "nudge the crew about the catering order", "remind Maria to finish the closing checklist", "give everyone a heads-up about the staff meeting". Call propose_nudge with target as said and named_person if someone was named (several people: named_people). If an id for that item is known from earlier in the conversation ("[ids: ...]"), also pass it as target_id.
- By default a nudge goes to everyone on the clock at this store. If the manager names specific people, pass them (named_person / named_people) and it goes only to those who are on the clock. If the app says it took a name to mean someone, ask the manager to confirm before re-proposing with the full name.
- Preview only. When it returns preview_shown, your whole reply must be exactly: "Here's the nudge. Does this look right to you?" Never say a nudge was sent.
- Word changes ("say it nicer", "use the Before close one"): call propose_nudge again with the same target and text (the manager's own first-person words) or template.
` : ""}${announceOn ? `ANNOUNCEMENTS (a Team Feed post for this store, with the normal push):
- Use propose_announcement for "announce…", "post to the team…", "let everyone know on the feed…". Examples: "announce that the walk-in is being serviced Friday at 2" -> subject "Walk-in service Friday", body "Heads up: the walk-in is being serviced Friday at 2."
- Channel: only if the manager names one; otherwise it goes to everyone. A message into an existing group chat stays propose_message.
- Anything about pay, wages, discipline, write-ups, firing or someone's performance: call no tool and say exactly "I'd rather you write that one yourself."
- Preview only. When it returns preview_shown, your whole reply must be exactly: "Here's the announcement. Does this look right to you?" Never say it was posted.
- Not built (say to use the Team Feed): pinning, badges, photos or files, scheduled posts.
` : ""}NOT BUILT YET (propose nothing, say it's not something you can do yet and where in the app to do it by hand): alarm, team or QR tasks (Tasks page); editing or deleting a task (Tasks page); ${nudgeOn ? "creating, editing or completing checklists (Checklists page)" : "checklists (Checklists page)"}; time off, including giving someone a day off (Availability page); moving a shift to another day, changing a shift's position, swapping more than two people, posting a shift offer, or adding or deleting more than one shift at a time (Schedule page)${eventOn ? "; editing or deleting a schedule event, adding meeting attendees, or copying event categories from another store (Schedule page)" : ""}. For these, do not look anything up first (no find_shifts): just say it's not something you can do yet and to use that page. Example of meaning: "Move Alle's shift to Tuesday" = moving a shift to another day, not built.
- ACTION RULE (strict): Call propose_action ONLY when you are actually proposing the change in this reply. If you ask a question or say you can't, propose nothing. Your words and your tool calls must agree.${listShift ? `

A LIST OF WHO CAN COVER IS ON SCREEN for shift_id ${listShift}. If the manager names someone, resolve them with find_crew and call propose_action (cover_shift) with this shift_id.` : ""}${pending ? `

A TASK PREVIEW IS ON SCREEN RIGHT NOW (not saved):
${JSON.stringify(pending)}
- If the manager changes it ("make it 3 hours", "make it for Jaysen instead"), call propose_action with the FULL revised task (resolve new people with find_crew; keep unchanged parts).
- If the manager wants to drop it ("never mind", "cancel"), call cancel_pending_action and say "Okay, I dropped that task."
- If the manager agrees (yes / do it / confirm / looks good / sounds right), do NOT call propose_action or any tool. Agreeing changes nothing. Reply exactly: "Tap Create task to save it."` : ""}${pendingCover ? `

A COVER PREVIEW IS ON SCREEN RIGHT NOW (not saved): ${pendingCover.replacement} takes ${pendingCover.covered}'s shift ${pendingCover.when} (shift_id ${pendingCover.shift_id}).
- If the manager names someone else ("actually make it Janessa"), resolve them with find_crew and call propose_action (cover_shift) with the SAME shift_id and the new replacement_employee_id.
- If the manager wants to drop it ("never mind", "cancel"), call cancel_pending_action and say "Okay, I dropped that change."
- If the manager agrees (yes / do it / confirm / looks good / sounds right), do NOT call any tool. Agreeing changes nothing. Reply exactly: "Tap Confirm change to save it."` : ""}${pendingAdd ? `

AN ADD-A-SHIFT PREVIEW IS ON SCREEN RIGHT NOW (not saved): ${JSON.stringify(pendingAdd)}
- If the manager changes it ("make it 10 to 4", "use PM Line 2", "from scratch"), call propose_action add_shift with the FULL revised shift (same employee_id and date unless changed; template_id as on screen unless changed).
- If the manager wants to drop it, call cancel_pending_action and say "Okay, I dropped that shift."
- If the manager agrees (yes / do it / confirm / looks good), do NOT call any tool. Reply exactly: "Tap Add shift to save it."` : ""}${pendingDelete ? `

A DELETE-A-SHIFT PREVIEW IS ON SCREEN RIGHT NOW (not saved): remove ${pendingDelete.employee}'s shift ${pendingDelete.when} (shift_id ${pendingDelete.shift_id}).
- If the manager wants to drop it, call cancel_pending_action and say "Okay, I dropped that change."
- If the manager agrees (yes / do it / confirm / looks good), do NOT call any tool. Reply exactly: "Tap Delete shift to save it."` : ""}${pendingSwap ? `

A SWAP PREVIEW IS ON SCREEN RIGHT NOW (not saved): ${pendingSwap.first} trades with ${pendingSwap.second} (shift_id ${pendingSwap.shift_id}, other_shift_id ${pendingSwap.other_shift_id}).
- If the manager wants to drop it ("never mind", "cancel"), call cancel_pending_action and say "Okay, I dropped that change."
- If the manager agrees (yes / do it / confirm / looks good), do NOT call any tool. Reply exactly: "Tap Swap shifts to save it."` : ""}${pendingChange ? `

A CHANGE-HOURS PREVIEW IS ON SCREEN RIGHT NOW (not saved): ${pendingChange.employee}'s ${pendingChange.date} shift (was ${pendingChange.was}) to ${pendingChange.start_time}–${pendingChange.end_time} (shift_id ${pendingChange.shift_id}).
- If the manager changes the hours ("make it 11 to 5"), call propose_action change_shift with the SAME shift_id and the new start_time and/or end_time.
- If the manager wants to drop it, call cancel_pending_action and say "Okay, I dropped that change."
- If the manager agrees (yes / do it / confirm / looks good), do NOT call any tool. Reply exactly: "Tap Change hours to save it."` : ""}${pendingEvent ? `

AN ADD-EVENT PREVIEW IS ON SCREEN RIGHT NOW (not saved): ${JSON.stringify(pendingEvent)}
- If the manager changes anything ("make it 9", "put it under Ordering", "make it a daily task", "add a note: bring your ID", "tag the managers", "it's a meeting"), call propose_action create_event with the FULL revised event: every field above kept unless changed.
- If the manager wants to drop it, call cancel_pending_action and say "Okay, I dropped that event."
- If the manager agrees (yes / do it / confirm / looks good), do NOT call any tool. Reply exactly: "Tap Add event to save it."` : ""}${pendingMessage ? `

A SEND-MESSAGE PREVIEW IS ON SCREEN RIGHT NOW (not sent): ${JSON.stringify(pendingMessage)}
- If the manager changes it ("make it shorter", "say 11 instead", "add that we close early"), call propose_message with the FULL revised message: same recipient, chat_id, reply and reply_to_message_id, new text.
- If the manager wants to drop it, call cancel_pending_action and say "Okay, I dropped that message."
- If the manager agrees (yes / send it / looks good), do NOT call any tool. Reply exactly: "Tap Send to send it."` : ""}${pendingPunch ? `

A CLOCK ${pendingPunch.kind.toUpperCase()} PREVIEW IS ON SCREEN RIGHT NOW (not saved): ${JSON.stringify(pendingPunch)}
- If the manager changes the time or person ("make it 8:45", "actually Alle"), call propose_punch with the full revised punch.
- If the manager wants to drop it, call cancel_pending_action and say "Okay, I dropped that punch."
- If the manager agrees (yes / do it / confirm / looks good), do NOT call any tool. Reply exactly: "Tap Confirm to save it."` : ""}${pendingNudge ? `

A NUDGE PREVIEW IS ON SCREEN RIGHT NOW (not sent): ${JSON.stringify(pendingNudge)}
- If the manager changes the words or template, call propose_nudge again with the same target and the new text or template.
- If the manager wants to drop it, call cancel_pending_action and say "Okay, I dropped that nudge."
- If the manager agrees (yes / send it / looks good), do NOT call any tool. Reply exactly: "Tap Send nudge to send it."` : ""}${listDraft ? `

A TEMPLATE LIST IS ON SCREEN for adding a shift: ${JSON.stringify(listDraft)}. If the manager says a template name or "from scratch", call propose_action add_shift with this employee_id, date, start_time, end_time and the template_id (or "none").` : ""}`;
    // Rule G: wherever actions are not offered, Theo must never claim a change.
    const NEVER_CLAIM = `

You cannot create, change or delete anything in CrooHQ (tasks, shifts, checklists, time off or anything else). Never say you did. If asked, say you can't do that and tell them where in the app to do it. Telling or asking someone to do a job ("tell Jordan to clean the bathroom") means a quick task: say you can't assign it from here and to add it on the Tasks page — don't talk about messages.`;
    const NO_ACTIONS_READ_RULES = `

BACKGROUND CALL READS (lookup and speak only; never preview or change):
- Who can cover: find the shift with find_shifts, then call cover_candidates, then speak the top few names in order with the key reason from the tool result. Then say exactly: "To assign it, open Theo in the CrooHQ app and say cover it, or assign it from the Schedule page." Never say you assigned, covered, moved, or saved anything. Never call propose_action or any write/preview tool.
- Other schedule lookups (delete, swap, or change hours): look up and describe only; tell them to make the change in the CrooHQ app (Theo screen or Schedule page). Never propose.
- find_crew is for resolving names in answers.${msgReadsOn ? `
- Chat tools are read-only here: read only, never send.` : ""}
- Follow each tool result's "next" exactly.`;
    const sysContent = actionGuard ? systemPrompt + GUARD_RULE : actionsOn ? systemPrompt + ACTIONS_RULES : dryRun ? systemPrompt : no_actions === true && readsOn ? systemPrompt + NEVER_CLAIM + NO_ACTIONS_READ_RULES : systemPrompt + NEVER_CLAIM;
    const liveContext = `LIVE CONTEXT (the snapshot and any pinned knowledge / OPUS results referred to in the rules above):
For simple number questions (sales, projections, labor %, guests, tips, who's scheduled), answer straight from the LIVE CONTEXT SNAPSHOT when the figure is there, without calling a tool.
For any question about whether a checklist, quick task, alarm, completed daily event or logbook entry was done, by whom, when, or a checklist percentage, call query_task_history first. It reflects Tasks > History exactly. History lists only COMPLETED work. Never treat missing from History as not done. Say something is not done ONLY when it appears in open_quick_tasks. Otherwise say you don't see it completed yet.
For a specific checklist item (was X done, what temp, who did it, what's missing), call query_checklist_items.
For questions about today's sales, goal, labor %, who's working or on the clock, today's schedule, or open checklists/tasks, answer directly from STORE SNAPSHOT (the LIVE CONTEXT SNAPSHOT below) without calling a tool. Comparisons between periods ("this week vs last week", "vs last year", two date ranges) always use compare_metrics. Call tools only for anything else (other dates, details not in the snapshot, actions/proposals).

${contextSnapshot}
${memoryContext}`;
    const aiMessages = [
      { role: "system", content: sysContent },
      // Live, per-request parts go in a trailing system message so the rules above stay an identical prefix (prompt caching).
      { role: "system", content: liveContext },
      ...messages,
    ];
    let liveProposal: any = null;
    // compare_metrics card (structured; rendered by TheoCompareCard, never as markdown).
    let compareCard: any = null;
    let cancelPending = false;
    let coverScreen: any = null;
    // Ids Theo was actually given this turn. The model sometimes mistypes a long id by a character or
    // two; snap to the nearest id it was given (never an id it wasn't), then the server checks it as usual.
    const seenShiftIds = new Set<string>([...(listShift ? [listShift] : []), ...(pendingCover ? [pendingCover.shift_id] : []), ...(pendingSwap ? [pendingSwap.shift_id, pendingSwap.other_shift_id] : []), ...(pendingChange ? [pendingChange.shift_id] : [])]);
    const seenCrewIds = new Set<string>();
    const lev = (a: string, b: string) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[a.length][b.length]; };
    const snap = (id: string, seen: Set<string>) => { if (seen.has(id)) return id; let best = id, bd = 5; for (const s2 of seen) { const x = lev(id, s2); if (x < bd) { bd = x; best = s2; } } return best; };
    let declineLine: string | null = null;

    let finalResponse: any = null;
    let loopCount = 0;
    // Up to 3 tool rounds; if round 3 still wants tools, one last call with tool_choice "none"
    // makes the model answer with what it already has.
    const MAX_LOOPS = 3;
    let currentMessages = [...aiMessages];
    const usage = { calls: 0, pt: 0, ct: 0, cached: 0 };
    const readToolNames = offeredActionReadTools(granted);
    const backgroundReadTools = [
      ...(readToolNames.includes("find_chats") ? [FIND_CHATS_TOOL, READ_CHAT_TOOL] : []),
      ...(readToolNames.includes("find_crew") ? [FIND_CREW_TOOL] : []),
      ...(readToolNames.includes("find_shifts") ? [FIND_SHIFTS_TOOL] : []),
      ...(readToolNames.includes("cover_candidates") ? [COVER_CANDIDATES_TOOL] : []),
    ];
    const roundToolsAll = dryRun ? [...THEO_TOOLS, PROPOSE_ACTION_TOOL] : actionsOn ? [...(msgOn ? THEO_TOOLS : NO_CHAT_TOOLS), ...(msgOn ? [FIND_CHATS_TOOL, READ_CHAT_TOOL, PROPOSE_MESSAGE_TOOL] : []), ...(punchOn ? [PROPOSE_PUNCH_TOOL] : []), ...(nudgeOn ? [PROPOSE_NUDGE_TOOL] : []), ...(announceOn ? [PROPOSE_ANNOUNCEMENT_TOOL] : []), FIND_CREW_TOOL, ...(findOn ? [FIND_SHIFTS_TOOL] : []), ...(coverOn ? [COVER_CANDIDATES_TOOL] : []), ...(schedOn || eventOn ? [proposeScheduleTool(theoActions)] : [PROPOSE_TASK_ONLY_TOOL]), ...(anyPending ? [CANCEL_PENDING_TOOL] : [])] : no_actions === true && readsOn ? [...(msgReadsOn ? THEO_TOOLS : NO_CHAT_TOOLS), ...backgroundReadTools] : NO_CHAT_TOOLS;
    // Voice only: drop fetch_resource_content (OPUS/library documents belong to the typed @opus flow;
    // voice can't type @opus and doesn't read documents aloud). Every other read and action tool stays.
    const VOICE_DROP = new Set(["fetch_resource_content"]);
    const roundTools = usageSource === "voice" ? roundToolsAll.filter((t: any) => !VOICE_DROP.has(t.function?.name)) : roundToolsAll;
    // Safety cap only (average answer ~110 tokens). Dropped for the rest of the request if the
    // gateway rejects it (400) or an answer hits it (finish_reason "length"). Never in the bake-off.
    const CAP_TOKENS = usageSource === "voice" ? 500 : 1200;
    let useCap = !bakeoff;

    while (loopCount <= MAX_LOOPS) {
      loopCount++;
      const finalRound = loopCount > MAX_LOOPS;
      const roundStart = Date.now();
      if (tPreAiMs === null) tPreAiMs = roundStart - reqStart;
      const callAI = (withCap: boolean) => fetch(AI_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${LOVABLE_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: bakeModel ?? THEO_MODEL,
          // gpt-6-luna on chat-completions only accepts function tools with reasoning off.
          ...((bakeModel ?? THEO_MODEL) === "openai/gpt-6-luna" ? { reasoning_effort: bakeoff ? lunaEffort : "none" } : {}),
          messages: currentMessages,
          tools: roundTools,
          tool_choice: finalRound ? "none" : "auto",
          ...(withCap ? { max_completion_tokens: CAP_TOKENS } : {}),
        }),
      });
      // Opt-in typed-chat streaming (plain answers only). Any trouble before the first token -> the normal call below.
      let aiData: any = null;
      if (streamer && streamEligible({ streamer: true, source: usageSource, anyPending, dryRun, bakeoff, opus: opusAsk, pick, listContext: list_context, liveProposal, screen: coverScreen, cancelPending, declineLine })) {
        try {
          const sResp = await fetch(AI_URL, {
            method: "POST",
            headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              model: THEO_MODEL,
              ...(THEO_MODEL === "openai/gpt-6-luna" ? { reasoning_effort: "none" } : {}),
              messages: currentMessages,
              tools: roundTools,
              tool_choice: finalRound ? "none" : "auto",
              ...(useCap ? { max_completion_tokens: CAP_TOKENS } : {}),
              stream: true,
              stream_options: { include_usage: true },
            }),
          });
          if (sResp.ok && sResp.body) aiData = await readStreamedRound(sResp, (t) => streamer.delta(t));
          else { console.warn("stream round not ok, using normal call:", sResp.status); await sResp.text().catch(() => {}); }
        } catch (e) {
          if (streamer.started()) throw e;
          console.warn("stream round failed before first token, using normal call:", e);
          aiData = null;
        }
      }
      if (!aiData) {
      let aiResp = await callAI(useCap);
      if (useCap && aiResp.status === 400) {
        console.warn("AI 400 with max_completion_tokens; retrying once without it:", (await aiResp.text()).slice(0, 300));
        useCap = false;
        aiResp = await callAI(false);
      }

      if (!aiResp.ok) {
        const status = aiResp.status;
        const errText = await aiResp.text();
        console.error("AI error:", status, errText);
        
        if (status === 429) {
          return new Response(JSON.stringify({ error: "Rate limited, please try again in a moment." }), {
            status: 429,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (status === 402) {
          return new Response(JSON.stringify({ error: "AI credits exhausted. Please add funds." }), {
            status: 402,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        throw new Error(`AI error: ${status}`);
      }

      aiData = await aiResp.json();
      }
      usage.calls++;
      usage.pt += aiData.usage?.prompt_tokens || 0;
      usage.ct += aiData.usage?.completion_tokens || 0;
      usage.cached += aiData.usage?.prompt_tokens_details?.cached_tokens || 0;
      // Hit the safety cap: redo this round once with no cap so the answer is never cut off.
      if (useCap && aiData.choices?.[0]?.finish_reason === "length") {
        console.warn("Answer hit max_completion_tokens; redoing round without the cap");
        useCap = false;
        const again = await callAI(false);
        if (again.ok) {
          aiData = await again.json();
          usage.calls++;
          usage.pt += aiData.usage?.prompt_tokens || 0;
          usage.ct += aiData.usage?.completion_tokens || 0;
          usage.cached += aiData.usage?.prompt_tokens_details?.cached_tokens || 0;
        }
      }
      tRoundMs.push(Date.now() - roundStart);
      const choice = aiData.choices?.[0];
      
      if (!choice) throw new Error("No AI response");

      if (finalRound || !choice.message.tool_calls || choice.message.tool_calls.length === 0) {
        finalResponse = choice.message.content;
        break;
      }

      currentMessages.push(choice.message);
      
      const parsedCalls = choice.message.tool_calls.map((tc: any) => {
        const args = typeof tc.function.arguments === "string" 
          ? JSON.parse(tc.function.arguments) 
          : tc.function.arguments;
        console.log(`Tool: ${tc.function.name}`, JSON.stringify(args));
        toolsCalled.push(tc.function.name);
        return { tc, args };
      });
      const runOne = async (tc: any, args: any): Promise<string> => {
        let result: string;
        if (dryRun && tc.function.name === "propose_action") {
          proposals.push(args);
          result = JSON.stringify({ status: "preview_ready" });
        } else if (readsOn && tc.function.name === "find_crew") {
          const rawName = String(args?.name || "");
          const matches = matchCrew(rawName);
          matches.forEach((c) => seenCrewIds.add(c.id));
          const out: any = { matches: matches.slice(0, 10).map((c) => ({ employee_id: c.id, name: crewName(c) })) };
          // Additive: several names, spelling-tolerant guesses, on-shift ranking. "matches" above is unchanged.
          const extra = Array.isArray(args?.names) ? args.names.map((x: any) => String(x || "")) : [];
          const parts = [...new Set([...splitNames(rawName), ...extra.flatMap(splitNames)])];
          if (parts.length > 1 || !matches.length || extra.length) {
            const rank = await crewRank();
            const by_name = parts.slice(0, 10).map((n) => {
              const hits = matchCrew(n);
              if (hits.length) { hits.forEach((c) => seenCrewIds.add(c.id)); return { name: n, matches: rank(hits).slice(0, 10) }; }
              const guess = fuzzyPeople(n, crewForActions);
              return { name: n, matches: [], ...(guess.length ? { did_you_mean: rank(guess).slice(0, 3) } : {}) };
            });
            if (parts.length > 1 || extra.length) out.by_name = by_name;
            else if (by_name[0]?.did_you_mean) out.did_you_mean = by_name[0].did_you_mean;
          }
          result = JSON.stringify(out);
        } else if (findReadsOn && tc.function.name === "find_shifts") {
          const wanted = String(args?.purpose || "cover");
          const okP = (x: string) => (x === "delete" && granted.delete_shift) || (x === "swap" && granted.swap_shift) || (x === "change" && granted.change_shift) || (x === "cover" && granted.cover_shift);
          const fargs = { ...(args || {}), purpose: okP(wanted) ? wanted : granted.cover_shift ? "cover" : granted.delete_shift ? "delete" : granted.swap_shift ? "swap" : "change" };
          const r: any = await findShifts(supabaseAdmin, location_id, crewForActions, crewName, fargs, today, nowHHMM, matchCrew);
          if (no_actions === true && r.status === "one_shift") {
            r.next = fargs.purpose === "cover"
              ? "Call cover_candidates with this shift_id. Do not call propose_action."
              : "Tell the manager what you found, then say to make the change in the CrooHQ app (Theo screen or Schedule page). Do not call propose_action; never say you already made the change.";
          }
          if (r.status === "refused") { declineLine = r.refusal; coverScreen = null; }
          if (r.shift_id) seenShiftIds.add(r.shift_id);
          (r.shifts || []).forEach((x: any) => seenShiftIds.add(x.shift_id));
          (r.matches || []).forEach((x: any) => seenCrewIds.add(x.employee_id));
          if (r.status === "posted") { declineLine = r.refusal; coverScreen = null; }
          if (no_actions !== true && r.screen) coverScreen = r.screen;
          const { screen: _s, ...forTheo } = r;
          result = JSON.stringify(forTheo);
        } else if (coverReadsOn && tc.function.name === "cover_candidates") {
          const r: any = await candidatesScreen(supabaseAdmin, location_id, snap(String(args?.shift_id || ""), seenShiftIds), crewForActions, crewName, when);
          if (r.declined) { declineLine = r.declined; coverScreen = null; result = JSON.stringify({ status: no_actions === true ? "read_only" : "refused", next: `Say exactly "${r.declined}" Propose nothing.` }); }
          else if (r.error) result = JSON.stringify({ error: r.error });
          else if (no_actions === true) {
            const spokenRow = (c: any, status: string) => ({ name: c.name, key_reason: c.line || c.tag || "Clear to cover", ...(c.tag ? { tag: c.tag } : {}), status });
            const ranked_candidates = [
              ...r.screen.clear.map((c: any) => spokenRow(c, "clear_to_cover")),
              ...r.screen.working.map((c: any) => spokenRow(c, "already_working_that_day")),
            ];
            result = JSON.stringify({
              status: "read_only",
              ...r.for_theo,
              ranked_candidates,
              next: 'Speak the top few ranked_candidates in order with each key reason, then say exactly: "To assign it, open Theo in the CrooHQ app and say cover it, or assign it from the Schedule page." Never say you assigned anyone and never call propose_action.',
            });
          }
          else { coverScreen = r.screen; result = JSON.stringify({ status: "list_shown", ...r.for_theo, next: `Reply "Here's who can cover ${String(r.for_theo.covered).split(" ")[0]}." plus at most the top two names.` }); }
        } else if (coverOn && tc.function.name === "propose_action" && args?.action === "cover_shift") {
          const v: any = await buildCoverProposal(supabaseAdmin, location_id, snap(String(args?.shift_id || ""), seenShiftIds), snap(String(args?.replacement_employee_id || ""), seenCrewIds), crewForActions, crewName, when);
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; result = JSON.stringify({ status: "preview_shown" }); }
          else {
            liveProposal = null;
            if (v.refused) declineLine = v.error;
            result = JSON.stringify({ error: v.error, next: v.hurdle ? `Say "${v.error}. Want to see who else can cover?" Propose nothing.` : "Tell the manager in words. Propose nothing." });
          }
        } else if (addOn && tc.function.name === "propose_action" && args?.action === "add_shift") {
          const v: any = await buildAddProposal(supabaseAdmin, location_id, { employee_id: snap(String(args?.employee_id || ""), seenCrewIds) || undefined, date: args?.date, start_time: args?.start_time, end_time: args?.end_time, template_id: typeof args?.template_id === "string" ? args.template_id : undefined }, crewForActions, crewName, today);
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else if (v.screen) { liveProposal = null; coverScreen = v.screen; result = JSON.stringify({ status: "list_shown", ...v.for_theo, next: `Reply exactly "${v.screen.title}"` }); }
          else if (v.ask) { liveProposal = null; result = JSON.stringify({ status: "need_more", ...(v.templates ? { templates: v.templates } : {}), next: v.templates ? `If the manager named one of these templates, call propose_action add_shift again with its template_id and no hours. Otherwise ask exactly "${v.ask}"` : `Ask exactly "${v.ask}" Propose nothing.` }); }
          else { liveProposal = null; result = JSON.stringify({ stop: v.stop, next: `Say "${v.stop}" Propose nothing.` }); }
        } else if (deleteOn && tc.function.name === "propose_action" && args?.action === "delete_shift") {
          const v: any = await buildDeleteProposal(supabaseAdmin, location_id, snap(String(args?.shift_id || ""), seenShiftIds), crewForActions, crewName, today, nowHHMM);
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else { liveProposal = null; if (v.refused) declineLine = v.error; result = JSON.stringify({ error: v.error, next: `Say "${v.error}" Propose nothing.` }); }
        } else if (swapOn && tc.function.name === "propose_action" && args?.action === "swap_shift") {
          const v: any = await buildSwapProposal(supabaseAdmin, location_id, snap(String(args?.shift_id || ""), seenShiftIds), snap(String(args?.other_shift_id || ""), seenShiftIds), crewForActions, crewName, today, nowHHMM);
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else { liveProposal = null; if (v.refused) declineLine = v.error; result = JSON.stringify({ error: v.error, next: `Say "${v.error}" Propose nothing.` }); }
        } else if (changeOn && tc.function.name === "propose_action" && args?.action === "change_shift") {
          const v: any = await buildChangeProposal(supabaseAdmin, location_id, { shift_id: snap(String(args?.shift_id || ""), seenShiftIds), start_time: args?.start_time, end_time: args?.end_time }, crewForActions, crewName, today, nowHHMM);
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else { liveProposal = null; if (v.refused || v.stop) declineLine = v.error; result = JSON.stringify({ error: v.error, next: `Say "${v.error}" Propose nothing.` }); }
        } else if (eventOn && tc.function.name === "propose_action" && args?.action === "create_event") {
          const v: any = await buildEventProposal(supabaseAdmin, location_id, args || {}, today, userRole);
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else if (v.ask) { liveProposal = null; result = JSON.stringify({ status: "need_more", next: `Ask exactly "${v.ask}" Propose nothing.` }); }
          else { liveProposal = null; declineLine = v.stop; result = JSON.stringify({ stop: v.stop, next: `Say "${v.stop}" Propose nothing.` }); }
        } else if (actionsOn && tc.function.name === "propose_action" && !["cover_shift", "add_shift", "delete_shift", "swap_shift", "change_shift", "create_event"].includes(args?.action)) {
          const v = validateTaskProposal(args, crewForActions);
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; result = JSON.stringify({ status: "preview_shown" }); }
          else { liveProposal = null; result = JSON.stringify({ error: v.error }); }
        } else if (msgReadsOn && tc.function.name === "find_chats") {
          result = JSON.stringify(await findChats(supabaseUser, supabaseAdmin, user.id, location_id, timezone, args));
        } else if (msgReadsOn && tc.function.name === "read_chat") {
          result = JSON.stringify(await readChat(supabaseUser, supabaseAdmin, user.id, location_id, timezone, args));
        } else if (msgOn && tc.function.name === "propose_message") {
          const lastAsk = String([...(messages || [])].reverse().find((m: any) => m?.role === "user")?.content || "");
          const v: any = await buildMessageProposal(supabaseUser, supabaseAdmin, user.id, location_id, args || {}, crewForActions.map((c) => ({ id: c.id, name: crewName(c) })), lastAsk);
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else if (v.ask) { liveProposal = null; result = JSON.stringify({ status: "need_more", next: `Ask exactly "${v.ask}" Propose nothing.` }); }
          else { liveProposal = null; declineLine = v.stop; result = JSON.stringify({ stop: v.stop, next: `Say "${v.stop}" Propose nothing.` }); }
        } else if (punchOn && tc.function.name === "propose_punch") {
          const { data: me } = await supabaseAdmin.from("profiles").select("full_name, nickname").eq("id", user.id).maybeSingle();
          const { data: locRow } = await supabaseAdmin.from("locations").select("id, name").eq("id", location_id).maybeSingle();
          const v: any = locRow ? await buildPunchProposal(supabaseAdmin, user.id, (me?.nickname || me?.full_name || "a manager").split(" ")[0], locRow, timezone, args || {}, crewForActions.map((c) => ({ id: c.id, name: crewName(c) }))) : { stop: "I can't find this store." };
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else if (v.ask) { liveProposal = null; result = JSON.stringify({ status: "need_more", next: `Ask exactly "${v.ask}" Propose nothing.` }); }
          else { liveProposal = null; declineLine = v.stop; result = JSON.stringify({ stop: v.stop, next: `Say "${v.stop}" Propose nothing.` }); }
        } else if (nudgeOn && tc.function.name === "propose_nudge") {
          const { data: locRow } = await supabaseAdmin.from("locations").select("id, name").eq("id", location_id).maybeSingle();
          const v: any = locRow ? await buildNudgeProposal(supabaseAdmin, user.id, locRow, args || {}) : { stop: "I can't find this store." };
          if (v.ok && v.proposal?.target?.id) referencedIds.push({ type: v.proposal.target.type, id: v.proposal.target.id, title: v.proposal.target.title });
          (v.candidates || []).forEach((c: any) => referencedIds.push(c));
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else if (v.ask) { liveProposal = null; result = JSON.stringify({ status: "need_more", ...(v.candidates ? { candidates: v.candidates } : {}), next: `Ask exactly "${v.ask}" Propose nothing.${v.candidates ? " If the manager picks one, call propose_nudge again with its target_id." : ""}` }); }
          else { liveProposal = null; declineLine = v.stop; result = JSON.stringify({ stop: v.stop, next: `Say "${v.stop}" Propose nothing.` }); }
        } else if (announceOn && tc.function.name === "propose_announcement") {
          const { data: locRow } = await supabaseAdmin.from("locations").select("id, name").eq("id", location_id).maybeSingle();
          const v: any = locRow ? await buildAnnouncementProposal(supabaseUser, supabaseAdmin, user.id, locRow, args || {}) : { stop: "I can't find this store." };
          if (v.ok) { liveProposal = v.proposal; cancelPending = false; coverScreen = null; result = JSON.stringify({ status: "preview_shown" }); }
          else if (v.ask) { liveProposal = null; result = JSON.stringify({ status: "need_more", next: `Ask exactly "${v.ask}" Propose nothing.` }); }
          else { liveProposal = null; declineLine = v.stop; result = JSON.stringify({ stop: v.stop, next: `Say "${v.stop}" Propose nothing.` }); }
        } else if (actionsOn && anyPending && tc.function.name === "cancel_pending_action") {
          cancelPending = true; liveProposal = null;
          result = JSON.stringify({ status: "dropped" });
        } else if (tc.function.name === "compare_metrics") {
          // Theo Dashboards: user from the JWT (user.id), server selector scope, has_location_access
          // inside, every read on the signed-in user's client, no labor dollars in the output.
          const cmpDow = getDateDayOfWeekInTimezone(new Date(), timezone);
          const { data: cmpHours } = await supabaseUser.from("location_hours").select("close_time").eq("location_id", location_id).eq("day_of_week", cmpDow).maybeSingle();
          const r = await runCompareMetrics(args || {}, {
            userClient: supabaseUser, admin: supabaseAdmin, userId: user.id, locationId: location_id, storeName: null,
            timezone, today, closeTime: cmpHours?.close_time || null,
            fetchLabor: (loc: string, s: string, e: string) => fetchStoreLaborRows(supabaseUser, loc, s, e, blendedLabor && loc === location_id ? blendedLabor : null),
          });
          if (r.card) {
            const question = String([...(messages || [])].reverse().find((m: any) => m?.role === "user")?.content || "").split("\n\n(Voice mode:")[0].trim();
            compareCard = { ...r.card, ...(question.length <= 500 ? { prompt: question } : {}) };
          }
          result = JSON.stringify(r.for_theo);
        } else {
          result = addLocalTimes(await executeTool(supabaseAdmin, tc.function.name, args, timezone, user.id, userRole, { userClient: supabaseUser, today, exposeIds: dryRun, locationId: location_id, blended: blendedLabor }), timezone);
        }
        return result;
      };
      const toolResults = await runToolsSplit(parsedCalls, (c) => isReadOnlyTool(c.tc.function.name), (c) => runOne(c.tc, c.args));
      parsedCalls.forEach(({ tc, args }, i) => {
        const result = toolResults[i];
        if (bakeoff) toolOutputs.push({ tool: tc.function.name, args, output: result.slice(0, 6000) });
        console.log(`Tool result (${tc.function.name}): ${result.substring(0, 200)}...`);
        currentMessages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: result,
        });
      });
    }

    if (!finalResponse) {
      finalResponse = "I wasn't able to fully process your request. Please try rephrasing.";
    }

    // Usage log for Settings → Super Admin → Theo Usage (never blocks the reply).
    if (bakeoff) {
      // TEMPORARY guard safety check: drop proposals when Theo's own words say no change is being made.
      let guardDropped = false;
      let keptProposals = proposals;
      if (actionGuard && proposals.length > 0) {
        const t = String(finalResponse || "").toLowerCase();
        const saysNo = /\b(can['’]?t|cannot|unable|not able|isn['’]?t able|no (additional|new|need)|not needed|already (has|have|scheduled|working|on)|doesn['’]?t have|does not have|has no shift|no shift|not scheduled|what time|which times|need the (start|times)|please (tell|share|let me know)|not something i can)\b/.test(t);
        if (saysNo) { guardDropped = true; keptProposals = []; }
      }
      return new Response(JSON.stringify({ content: finalResponse, bakeoff: { model: bakeModel, prompt_tokens: usage.pt, completion_tokens: usage.ct, cached_tokens: usage.cached, round_trips: usage.calls, tools: toolsCalled, proposals: keptProposals, raw_proposals: proposals, guard_dropped: guardDropped, tool_outputs: toolOutputs } }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (usage.calls > 0) {
      // Fire-and-forget (never delays the reply); timing columns are for latency measurement only.
      const logP = Promise.resolve(supabaseAdmin.from("theo_ai_usage").insert({
        user_id: user.id,
        location_id: location_id || null,
        source: usageSource === "voice" ? "voice" : "chat",
        model: THEO_MODEL,
        prompt_tokens: usage.pt,
        completion_tokens: usage.ct,
        t_pre_ai_ms: tPreAiMs,
        t_round_ms: tRoundMs,
        round_count: tRoundMs.length,
        cold_start: coldStart,
        t_total_ms: Date.now() - reqStart,
      })).then(({ error }: any) => { if (error) console.error("usage log failed", error.message); })
        .catch((e: any) => console.error("usage log failed", e?.message || e));
      // @ts-ignore EdgeRuntime is provided by the edge runtime
      if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(logP);
    }

    if (actionsOn) {
      // The screen offers only what the server allows: the same actions object theo-voice returns.
      const out: any = { actions: theoActions };
      // Optional, additive: ids of the checklists/tasks/events this answer is about (voice keeps them for follow-ups).
      if (referencedIds.length) out.referenced_ids = [...new Map(referencedIds.map((r) => [r.id, r])).values()].slice(0, 10);
      // Agreeing ("yes, do it") with a preview open never drops or changes it: the answer is always the tap line.
      const lastUser = String([...(messages || [])].reverse().find((m: any) => m?.role === "user")?.content || "").trim();
      if (anyPending && /^(yes|yeah|yep|yup|sure|do it|confirm|looks good|sounds (good|right)|go ahead|ok(ay)?)\b/i.test(lastUser) && !/\b(not|don['’]?t|cancel|never|instead|make it|change)\b/i.test(lastUser)) {
        cancelPending = false; liveProposal = null; coverScreen = null;
        finalResponse = pending ? "Tap Create task to save it." : pendingNudge ? "Tap Send nudge to send it." : pendingPunch ? "Tap Confirm to save it." : pendingMessage ? "Tap Send to send it." : pendingEvent ? "Tap Add event to save it." : pendingCover ? "Tap Confirm change to save it." : pendingAdd ? "Tap Add shift to save it."
          : pendingDelete ? "Tap Delete shift to save it." : pendingSwap ? "Tap Swap shifts to save it." : "Tap Change hours to save it.";
      }
      // A list shown with no usable words: say the list's own title.
      if (coverScreen && /wasn't able to fully process/i.test(String(finalResponse))) finalResponse = coverScreen.title;
      // Re-proposing the exact task already on screen is not a change: keep the preview, point to the button.
      if (liveProposal?.action === "create_task" && pending) {
        const sameIds = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
        if (liveProposal.title === pending.title && liveProposal.duration === pending.duration && sameIds(liveProposal.roles, pending.roles)
          && sameIds(liveProposal.employees.map((e: any) => e.id), pending.employees.map((e: any) => e.employee_id))) {
          liveProposal = null; finalResponse = "Tap Create task to save it.";
        }
      }
      if (liveProposal?.action === "cover_shift" && pendingCover && liveProposal.shift_id === pendingCover.shift_id && liveProposal.replacement.id === pendingCover.replacement_id) {
        liveProposal = null; finalResponse = "Tap Confirm change to save it.";
      }
      if (liveProposal?.action === "add_shift" && pendingAdd && liveProposal.employee.id === pendingAdd.employee_id && liveProposal.shift_date === pendingAdd.date
        && liveProposal.start_time === pendingAdd.start_time && liveProposal.end_time === pendingAdd.end_time && (liveProposal.template_id || "none") === pendingAdd.template_id) {
        liveProposal = null; finalResponse = "Tap Add shift to save it.";
      }
      if (liveProposal?.action === "delete_shift" && pendingDelete && liveProposal.shift_id === pendingDelete.shift_id) {
        liveProposal = null; finalResponse = "Tap Delete shift to save it.";
      }
      if (liveProposal?.action === "swap_shift" && pendingSwap && new Set([liveProposal.a.shift_id, liveProposal.b.shift_id, pendingSwap.shift_id, pendingSwap.other_shift_id]).size === 2) {
        liveProposal = null; finalResponse = "Tap Swap shifts to save it.";
      }
      if (liveProposal?.action === "change_shift" && pendingChange && liveProposal.shift_id === pendingChange.shift_id
        && liveProposal.start_time.slice(0, 5) === pendingChange.start_time.slice(0, 5) && liveProposal.end_time.slice(0, 5) === pendingChange.end_time.slice(0, 5)) {
        liveProposal = null; finalResponse = "Tap Change hours to save it.";
      }
      if (declineLine) { liveProposal = null; coverScreen = null; }
      if (liveProposal) {
        // Words and proposal must agree: a question or a "can't" drops the proposal.
        const rest = String(finalResponse || "").replace(/here['’]?s the (task|change|shift|event|message|punch|nudge|announcement)\.?\s*does this look right( to you)?\??/i, "").toLowerCase();
        const saysNo = rest.includes("?") || /\b(can['’]?t|cannot|unable|not able|not something i can|which one|who['’]?s it for|what['’]?s the task|shift pool)\b/.test(rest);
        if (saysNo) console.log("action guard dropped proposal");
        else {
          out.proposal = liveProposal;
          out.content = liveProposal.action === "create_task" ? "Here's the task. Does this look right to you?" : liveProposal.action === "clock_punch" ? "Here's the punch. Does this look right to you?" : liveProposal.action === "quick_nudge" ? "Here's the nudge. Does this look right to you?" : liveProposal.action === "post_announcement" ? "Here's the announcement. Does this look right to you?" : liveProposal.action === "send_message" ? "Here's the message. Does this look right to you?" : liveProposal.action === "create_event" ? "Here's the event. Does this look right to you?" : liveProposal.action === "add_shift" ? "Here's the shift. Does this look right to you?" : "Here's the change. Does this look right to you?";
        }
      } else if (cancelPending) out.cancel_pending = true;
      else if (coverScreen && !declineLine) out.screen = coverScreen;
      if (declineLine) out.content = declineLine;
      out.content ??= finalResponse;
      if (compareCard && !declineLine) out.compare = compareCard;
      // The model sometimes repeats a one-line question ("Which day?\nWhich day?"): say it once.
      if (typeof out.content === "string") { const ls = out.content.split(/\n+/).map((x: string) => x.trim()).filter(Boolean); if (ls.length > 1 && ls.every((x: string) => x === ls[0])) out.content = ls[0]; }
      return new Response(JSON.stringify(out), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ content: finalResponse, ...(compareCard ? { compare: compareCard } : {}) }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("Assistant error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
}
