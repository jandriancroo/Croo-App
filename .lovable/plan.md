# Part 2 — Time Tracking shows the server's hours

## Answers up front

**Data source: `labor_shifts.paid_hours`, not `shift_flags.paid_min`.**
- `payroll_hours` (what the payroll export uses) doesn't call `_labor_pair_shifts` itself. It loads its shifts from `public.labor_shifts(_location_id, week_start, week_end)` into a temp table. So Time Tracking and payroll read the same rows, and the hours match by construction.
- `labor_shifts` calls `_labor_pair_shifts(_location_id, v_d, v_d = v_today, true)`, so `_new_rule` is true. `shift_flags` → `_shift_flags_with_rules` calls `_labor_pair_shifts(_location_id, g::date, g::date = v_today, true)`, so it's also true. All three share one pairing with the same live-today setting.
- `paid_min` is floored to whole minutes, so Denise would still be off by one minute (5.58 vs 5.59). `paid_hours` is `round(ph, 4)`, so it has no rounding gap. `labor_shifts` is manager-only and allows ranges up to 44 days. Pay periods are within that.

**How Toast/Aloha stores are detected:** the existing `labor_source_for(_location_id)` call, already used on the Schedule and Employee Profile screens. It returns `'punch_clock'` unless an active POS integration has `pull_labor = 'true'`. Then it returns `'toast'`, `'aloha'`, `'qubeyond'` or `'clover'`. The note shows for any value other than `punch_clock`, with the POS name filled in, e.g. "Hours for this store come from Toast (see Labor)".

**Nothing changes in `supabase/`, `drizzle/`, migrations or edge functions.** There's no SQL and no RPC body change, and no punch is written. `PunchClock.tsx`, `ShiftSummaryCard.tsx`, `src/utils/payrollCalculations.ts`, `usePersonalPayData.tsx` and `useTipDistribution.tsx` stay as they are.

## Checks before building (read-only)

1. Confirm that `labor_shifts` returns zero rows for Hayward (Toast) and Virginia St (Aloha) over the current period. If it does return rows, I'll tell you before building.
2. Confirm that `labor_shifts.paid_hours` is 5.59 for Denise H. 12/4 and 7.95 for Erick T. 12/5 at Palm Springs. Also check how `payroll_hours` treats `resolved_zero` shifts, so the screen matches the export for "zeroed" shifts too.

## Files that change

| File | Change |
|---|---|
| `src/hooks/useLaborShiftHours.ts` (new) | React Query hook modeled on `useShiftFlags`: same key style (`['labor-shift-hours', loc, start, end]`), `staleTime` 60 s, no refetch on focus, multi-store merge, plus `invalidateLaborShiftHours`. Calls `labor_shifts` for the selected period and also fetches `labor_source_for`. |
| `src/lib/timeTracking/serverHours.ts` (new) | Pure helpers: `buildShiftHoursMap(rows)` → `Map<clock_in_punch_id, paid_hours>`; `dayServerHours(dayPunches, map)` sums the map values for the day's `clock_in` punch ids (returns null when there are no matches or the map isn't loaded); `headerHoursLabel(total, filtersOn)` adds "· period total" when a filter is on. |
| `src/lib/timeTracking/serverHours.test.ts` (new) | Tests for the map, the day sum (duplicate breaks don't matter, a missing map gives null), and the label. |
| `src/hooks/usePayrollData.tsx` | Use the hook. `card.totalHours` = server sum over the unfiltered card. The approval tally (~322) uses the same map, with no extra query. Delete the local `calculateDayHours` (~590) and remove it from the hook's return. Expose `serverHoursError`, `serverHoursLoading`, `laborSource` and `dayHours(dayPunches)`. Invalidate it in the places that already invalidate shift flags after punch edits. |
| `src/components/timetracking/DesktopTimeTrackingTable.tsx` | Row hours (~162) and week band (~68) come from `dayHours`, with a dash when null. Remove the `calculateDayHours` prop. The header shows the "period total" label when a filter is on. |
| `src/components/timetracking/DayByDayView.tsx` | Day rows and the day header total (~90) come from `dayHours`, with a dash when null. Remove the prop. |
| `src/components/timetracking/PunchApprovalRow.tsx` | `PunchGroupHeader` accepts a nullable total (shows a dash) and an optional "period total" suffix. |
| `src/pages/PayrollReview.tsx` | Close-period list (~103) uses `dayHours`. Remove the `calculateDayHours` props (~439–489). Add an error banner in the same style as "Flags couldn't load": "Hours couldn't load. Refresh to retry." Add the Toast/Aloha note. |
| `src/components/timetracking/ClosePeriodDialog.tsx` | Show a dash when hours are null. Only touched if the type change needs it. |
| `src/components/timetracking/EditShiftForm.tsx` | Collapse duplicate breaks, display only (see below). |
| `src/components/timetracking/editShiftBreaks.ts` + `.test.ts` (new) | Pure collapse helper and its tests. |
| `AGENTS.md` | One rule: Time Tracking hours come only from `labor_shifts.paid_hours` keyed by `clock_in_punch_id`, with no browser math. |

While loading, hours show the existing dash. On error, hours show a dash plus the banner. Live shifts show whatever the server returns.

## Collapsing duplicate breaks in Edit Shift

- `buildShifts` groups breaks with the same start time, end time and type into one line. Each line keeps `id`/`endId` (the first row) plus `dupStartIds[]` and `dupEndIds[]` (the hidden copies), and shows "N duplicate break rows".
- The "delete removed breaks" step (~428) adds every visible line's `dupStartIds` and `dupEndIds` to its keep-sets. Saving with no changes deletes nothing.
- Removing the line drops all of its ids from the keep-sets, so all of them are deleted. That's the same as removing a single break today.
- Editing the line's times updates only the first id. The hidden duplicates stay exactly as they are. Nothing is cleaned up automatically.
- Tests: saving with no changes gives an empty delete list, and removing the line deletes every id on it.

## Optional ideas
- None.
