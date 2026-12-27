/**
 * Paired punch-clock tablets cannot read labor_rules (no device read policy), so the
 * punch clock saw no rules and treated early clock-in as off.
 *
 * Fallback: when the direct labor_rules read returns no row on a paired tablet, ask
 * punch_device_clock_in_rules() for ONLY the two early clock-in fields of the tablet's
 * own store. Everything else keeps the values the tablet uses today when rules are
 * missing: unscheduled clock-in allowed (default true), meal break 30 (blank), and no
 * Rest button (rest blank). So only early clock-in changes.
 */
export interface PunchClockLaborRules {
  allow_unscheduled_clock_in: boolean;
  allow_early_clock_in: boolean;
  early_clock_in_minutes: number;
  meal_break_duration: number | null;
  rest_break_duration: number | null;
}

export interface DeviceClockInRulesRow {
  allow_early_clock_in: boolean | null;
  early_clock_in_minutes: number | null;
}

/** Same mapping as the direct labor_rules read in PunchClock. */
export function laborRulesFromRow(data: Partial<PunchClockLaborRules>): PunchClockLaborRules {
  return {
    allow_unscheduled_clock_in: data.allow_unscheduled_clock_in ?? true,
    allow_early_clock_in: data.allow_early_clock_in ?? true,
    early_clock_in_minutes: data.early_clock_in_minutes ?? 30,
    meal_break_duration: data.meal_break_duration ?? null,
    rest_break_duration: data.rest_break_duration ?? null,
  };
}

/** Device fallback row -> punch clock rules, leaving non-early fields at today's missing-rules values. */
export function laborRulesFromDeviceRow(
  row: DeviceClockInRulesRow | null | undefined,
): PunchClockLaborRules | null {
  if (!row) return null;
  return {
    allow_unscheduled_clock_in: true,
    allow_early_clock_in: row.allow_early_clock_in ?? true,
    early_clock_in_minutes: row.early_clock_in_minutes ?? 30,
    meal_break_duration: null,
    rest_break_duration: null,
  };
}

/**
 * Decide which rules the punch clock uses.
 * - directRow present: use it exactly as today (managers / signed-in users with store access).
 * - no direct row, not paired: unchanged (rules stay unloaded).
 * - no direct row, paired: use the device fallback if it returned a row; otherwise unchanged.
 */
export async function resolvePunchClockLaborRules(opts: {
  directRow: Partial<PunchClockLaborRules> | null;
  paired: boolean;
  locationId: string;
  fetchDeviceRules: (locationId: string) => Promise<DeviceClockInRulesRow | null>;
}): Promise<PunchClockLaborRules | null> {
  if (opts.directRow) return laborRulesFromRow(opts.directRow);
  if (!opts.paired) return null;
  try {
    const row = await opts.fetchDeviceRules(opts.locationId);
    return laborRulesFromDeviceRow(row);
  } catch {
    return null;
  }
}
