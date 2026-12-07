<!--
SHARED WORKSPACE — cross-session reference for Jordan + Lovable + Claude.

Convention for every MD file in this tree:
  - Entries are dated and attributed: [YYYY-MM-DD · Author: Lovable/Claude/Jordan]
  - Each item has STATUS: OPEN / IN-PROGRESS / DONE / WONTFIX
  - Newest entries at top
  - Never delete old entries — strike-through (~~text~~) or mark "SUPERSEDED by <link>"
    so history is preserved (same archive-don't-delete discipline as the data)
-->

# Handoff

Cross-session handoff log. Newest entry at top. Never delete an old entry — strike it through or mark it SUPERSEDED.

## [2026-12-06 · Author: Ryan (Grok Bot) via Lovable] Cash log business-day fix — STATUS: DONE

- Files: src/lib/cashLogBusinessDay.ts (+ .test.ts), src/hooks/useLogBookData.tsx, src/components/logbook/LogBookNewEntrySheet.tsx, src/components/logbook/SafeCountForm.tsx, src/components/dashboard/CashHandlingTasks.tsx.
- Safe counts made "today" now file under the business date (getBusinessDateInTimezone), same as drawer counts; an explicitly picked past date is kept. The AM/PM slot check and the dashboard cash tasks use the business date too.
- AM/PM rule: after midnight but before the overnight cutoff → PM of the prior business day; otherwise AM before 15:00 (SAFE_COUNT_PM_START_HOUR), PM from 15:00. If that slot is taken, default to the other open slot. URL ?shift= and the manual toggle still win.
- Punch clock / time_punches / Time Tracking: not touched. Data cleanup of 3 Hemet safe-count rows done separately by Ryan with backup.

## [2026-12-05 · Author: Ryan (Grok Bot) via Lovable] COGS server function — STATUS: DONE (built, switch OFF, not published)

- What: public.get_period_cogs(p_location_id, p_start, p_end, p_count_id default null). Migration drizzle/migrations/0125_get_period_cogs.sql. It adds only the function, REVOKE ALL FROM PUBLIC, anon / GRANT EXECUTE TO authenticated, and idx_sales_cache_loc_date_net on sales_cache (location_id, sale_date) INCLUDE (net_sales).
- Security: SECURITY DEFINER, search_path = public, pg_temp. Access requires auth.uid(), has_location_access, (super admin or a user_locations row), and has_role_or_higher shift_manager. Every denial returns the same 42501. Range is checked after auth: start <= end and at most 370 days, else 22023.
- Switch: FEATURE_FLAGS.USE_SERVER_COGS in src/config/featureFlags.ts, default false. Only caller: src/lib/periodCogs.ts. Wired so far: useReportData COGS totals only.
- Not switched yet (locked Inventory feature, needs Jordan's "unlock please"): PeriodDetailPanel, COGSReport, LiteCogsPanel/liteCogs, the Inventory COGS pill. Also not switched: ai-assistant calculate_cogs.
- Undo: set the switch false or revert the commits. In the DB: DROP FUNCTION public.get_period_cogs(uuid,date,date,uuid); DROP INDEX public.idx_sales_cache_loc_date_net. No data was changed.
- Plan/benchmarks: /workspace/cogs-rpc-plan/PLAN.md (Ryan's box).
- Punch clock / time_punches / labor: not touched.
