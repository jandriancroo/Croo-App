# Cash log business-day fix (Hemet safe counts)

Reviewed against the current code. The approach holds; three adjustments below.

## Files to touch
1. `src/lib/cashLogBusinessDay.ts` (new): `SAFE_COUNT_PM_START_HOUR = 15` and `getSafeCountShiftForTimestamp(ts, timezone, closeTime)`. It returns `{ businessDate, shift }`, uses `getBusinessDateForTimestamp`, and returns PM when the business date is earlier than the local calendar date. Otherwise it returns AM before 15:00 and PM from 15:00. A small `pickSafeCountShift(suggested, existing)` falls back to the other open slot.
2. `src/lib/cashLogBusinessDay.test.ts` (new): the 4 cases you listed, plus fallback tests for "slot taken" and "both taken".
3. `src/components/logbook/LogBookNewEntrySheet.tsx`, Safe Count branch only (lines ~698–758): use the business date for the key and the `entry_date` when the selected date is today. A past date the user picked stays as it is. Pass `defaultShift = preselectedShift || pickSafeCountShift(suggested, existingSafeCountShifts)`.
4. `src/components/logbook/SafeCountForm.tsx`: the default is computed inside the form (line 63, "AM unless AM exists"), not in the sheet. I'll keep that line as the fallback only. When the sheet passes a default, the form uses it. The toggle stays unchanged.
5. `src/hooks/useLogBookData.tsx`: `safe-count-entries` query and key (lines 401–415) use the business date when the selected date is today.
6. `src/components/dashboard/CashHandlingTasks.tsx`: `today` (line 27) becomes `getBusinessDateForTimestamp(new Date(), timezone, closeTime)`. It applies to both safe and drawer checks. The `"shift":"AM"` matching stays.
7. `SHARED_WORKSPACE/HANDOFF.md`: new entry at the top, with the exact text you gave.

## Concerns
- **"Is today" check:** the code currently uses the device's local midnight (`isPastDate`, line 163). At 00:07 the picker shows calendar Dec 6. I'll treat "selected = store calendar today" as the default flow and map it to the business date, so Dec 6 → Dec 5 before cutoff. Explicitly picking Dec 5 already saves Dec 5.
- **Default arrives before data:** SafeCountForm sets its shift with `useState` once, possibly before the business-day entries load. This race exists today. I'll add a small effect: until the user touches the toggle, the default updates when the existing slots arrive. A manual choice is never overridden.
- **Close time on the dashboard:** I need to confirm CashHandlingTasks can get close time from `useLocationTimezone`. It currently reads the timezone another way. If close time isn't available there, I'll pull it from the same hook. That's a read-only change.
- **Bank-run check:** `checkPreviousNightNeededBankRun` reads entries by `entry_date`. It becomes correct for new rows. Old calendar-dated rows stay as they are, which is your separate cleanup.
- **Daytime close stores:** these keep the calendar date, since cutoff ≥ 12 never rolls back. 00:30 → AM, matching the existing helper.

## Not touched
timezoneUtils' existing functions, punch clock, time_punches, Time Tracking, auto clock-out, payroll, LogBookAlerts, grouping of other categories. No migrations and no data writes. No test saves in the preview.
