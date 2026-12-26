/**
 * Chat / alerts #4 (Jordan, Dec 26 2026): the "While you were gone" popup is only for alerts that
 * do-not-disturb held while the person was off the clock, and only once they are clocked in.
 * Never shown where do-not-disturb is off for this person's role at the current store's organization.
 */
export interface GoneAlert {
  id: string;
  held: boolean;
  seen_at: string | null;
  location_id?: string | null;
}

export interface GoneGate {
  /** Do-not-disturb is on for this person's role in the current store's organization. */
  dndOnHere: boolean;
  /** The person is clocked in right now (any of their stores). */
  clockedIn: boolean;
  /** Organizations where do-not-disturb is on for this person's role. */
  dndOrgIds: Set<string>;
  /** location_id -> organization_id for the alerts' stores. */
  orgByLocation: Map<string, string | null>;
}

export function whileYouWereGoneAlerts<T extends GoneAlert>(items: T[], gate: GoneGate): T[] {
  if (!gate.dndOnHere || !gate.clockedIn) return [];
  return items.filter((i) => {
    if (!i.held || i.seen_at) return false;
    if (!i.location_id) return true;
    const org = gate.orgByLocation.get(i.location_id);
    // An alert from a store whose organization has do-not-disturb off was never held by it.
    return !!org && gate.dndOrgIds.has(org);
  });
}

/** Pure: clocked in when the latest clock-in in the last 24h has no clock-out after it (same rule as openClockIn). */
export function isClockedInFromPunches(punches: Array<{ punch_type: string; punch_time: string }>, now = Date.now()): boolean {
  const sorted = punches
    .map((p) => ({ ...p, t: new Date(p.punch_time).getTime() }))
    .filter((p) => p.t <= now)
    .sort((a, b) => a.t - b.t);
  const ins = sorted.filter((p) => p.punch_type === 'clock_in' && p.t > now - 24 * 3600_000);
  if (ins.length === 0) return false;
  const last = ins[ins.length - 1];
  return !sorted.some((p) => p.punch_type === 'clock_out' && p.t > last.t);
}
