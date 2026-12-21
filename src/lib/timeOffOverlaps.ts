// RC-166 overlap warning for approvers (Ryan, Dec 15 2026).
// Rule (Jordan): before approving, warn when the request overlaps the person's OTHER time off or their scheduled
// shifts at any of their stores. Warn only — approving stays allowed (same pattern as the RC-147 blackout warning).
// Source: 0166 time_off_request_overlaps (the database decides who may see it). Fallback when it's not applied:
// what this manager can already read — the person's other requests the list query can see and shifts at the
// store being viewed.

import { supabase } from "@/integrations/supabase/client";
import { isMissingDbFunction } from "@/lib/multiStoreTimeOff";
import { requestDays } from "@/lib/timeOffBlackouts";

export interface OverlapHit {
  kind: "time_off" | "shift";
  locationName: string | null;
  /** yyyy-MM-dd */
  date: string;
  startTime: string | null;
  endTime: string | null;
  requestType: string | null;
  /** time off: pending / approved; shift: published / draft */
  status: string | null;
}

const fmtDay = (d: string) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

function fmtTime(t: string | null): string {
  if (!t) return "";
  const [hh, mm] = t.split(":").map(Number);
  if (Number.isNaN(hh)) return "";
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return h12 + (mm ? ":" + String(mm).padStart(2, "0") : "") + (hh < 12 ? " AM" : " PM");
}

/** One line per thing that overlaps, e.g. "Shift at Sewell: Dec 9, 10 AM–4 PM" / "Unpaid time off (approved) at Sewell: Dec 10". */
export function overlapLines(hits: OverlapHit[], max = 8): string[] {
  const groups = new Map<string, { head: string; days: string[] }>();
  for (const h of hits) {
    if (h.kind === "shift") {
      const key = "s|" + h.locationName + "|" + h.date + "|" + h.startTime + "|" + h.endTime;
      const times = h.startTime && h.endTime ? ", " + fmtTime(h.startTime) + "–" + fmtTime(h.endTime) : "";
      groups.set(key, {
        head: "Shift" + (h.locationName ? " at " + h.locationName : "") + (h.status === "draft" ? " (draft)" : "") + ": " + fmtDay(h.date) + times,
        days: [],
      });
    } else {
      const type = h.requestType === "unpaid" ? "Unpaid time off" : "Paid time off";
      const head = type + (h.status ? " (" + h.status + ")" : "") + (h.locationName ? " at " + h.locationName : "");
      const key = "t|" + head;
      const g = groups.get(key) ?? { head, days: [] };
      if (!g.days.includes(h.date)) g.days.push(h.date);
      groups.set(key, g);
    }
  }
  const lines = Array.from(groups.values()).map((g) => (g.days.length ? g.head + ": " + g.days.sort().map(fmtDay).join(", ") : g.head));
  if (lines.length > max) return [...lines.slice(0, max), "and " + (lines.length - max) + " more"];
  return lines;
}

function fromRpc(rows: any[]): OverlapHit[] {
  return rows
    .filter((r) => r && (r.kind === "time_off" || r.kind === "shift") && r.overlap_date)
    .map((r) => ({
      kind: r.kind,
      locationName: r.location_name ?? null,
      date: String(r.overlap_date).slice(0, 10),
      startTime: r.start_time ?? null,
      endTime: r.end_time ?? null,
      requestType: r.request_type ?? null,
      status: r.status ?? null,
    }));
}

async function fallback(requestId: string, currentLocation: { id: string; name: string } | null | undefined): Promise<OverlapHit[]> {
  const { data: req } = await supabase
    .from("availability_requests")
    .select("id, user_id, start_date, end_date")
    .eq("id", requestId)
    .maybeSingle();
  if (!req?.user_id || !req.start_date) return [];
  const days = requestDays(req.start_date, req.end_date);
  const daySet = new Set(days);
  const lo = days[0];
  const hi = days[days.length - 1];
  const hits: OverlapHit[] = [];

  const { data: others } = await supabase
    .from("availability_requests")
    .select("id, location_id, start_date, end_date, start_time, end_time, request_type, status")
    .eq("user_id", req.user_id)
    .neq("id", requestId)
    .in("status", ["pending", "approved"])
    .lte("start_date", hi);
  for (const o of (others || []) as any[]) {
    for (const d of requestDays(o.start_date, o.end_date)) {
      if (!daySet.has(d)) continue;
      hits.push({
        kind: "time_off",
        locationName: o.location_id && o.location_id === currentLocation?.id ? currentLocation.name : null,
        date: d,
        startTime: o.start_time ?? null,
        endTime: o.end_time ?? null,
        requestType: o.request_type ?? null,
        status: o.status ?? null,
      });
    }
  }

  if (currentLocation?.id) {
    const { data: shifts } = await (supabase.from("scheduled_shifts" as any) as any)
      .select("shift_date, start_time, end_time, is_phantom, is_time_off, schedules!inner(location_id, is_published)")
      .eq("user_id", req.user_id)
      .eq("schedules.location_id", currentLocation.id)
      .gte("shift_date", lo)
      .lte("shift_date", hi);
    for (const s of (shifts || []) as any[]) {
      if (s.is_phantom || s.is_time_off) continue;
      hits.push({
        kind: "shift",
        locationName: currentLocation.name,
        date: s.shift_date,
        startTime: s.start_time ?? null,
        endTime: s.end_time ?? null,
        requestType: null,
        status: s.schedules?.is_published ? "published" : "draft",
      });
    }
  }
  return hits.sort((a, b) => a.date.localeCompare(b.date));
}

/** Never throws: any failure means "no warning", like the blackout check. */
export async function findTimeOffOverlaps(
  request: { id?: string | null },
  currentLocation: { id: string; name: string } | null | undefined,
): Promise<OverlapHit[]> {
  if (!request.id) return [];
  try {
    const { data, error } = await (supabase.rpc as any)("time_off_request_overlaps", { _request_id: request.id });
    if (!error && Array.isArray(data)) return fromRpc(data);
    if (error && !isMissingDbFunction(error)) return [];
    return await fallback(request.id, currentLocation);
  } catch {
    return [];
  }
}
