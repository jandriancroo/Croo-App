# Time Tracking

- Time Tracking hours (rows, week band, employee/day headers, close-period list) come only from labor_shifts.paid_hours keyed by clock_in_punch_id (hooks/useLaborShiftHours.ts + lib/timeTracking/serverHours.ts; resolved_zero shows 0 like payroll_hours); never browser punch math, dash when unavailable, POS-labor stores show a note. Edit Shift collapses duplicate break rows for display only, carrying all ids (components/timetracking/editShiftBreaks.ts). Why: screen must equal the payroll export.
