-- Undo for drizzle/migrations/0143_store_closures.sql (Store Closures, RC-110).
-- Removes only what 0143 added. Closure rows entered by managers are lost with the tables.
-- Nothing else reads these yet (the Salary build will; revert it first if it has shipped).
-- blackout_dates, punches, payroll_hours, labor_shifts and pay math were never touched, so nothing to restore.
DROP FUNCTION IF EXISTS public._is_store_closed(uuid, date);
DROP FUNCTION IF EXISTS public._store_closure_label(uuid, date);
DROP FUNCTION IF EXISTS public._store_holiday_date(text, integer);
DROP TABLE IF EXISTS public.location_holiday_closures;  -- drops its policies too
DROP TABLE IF EXISTS public.location_closures;          -- drops its policies too
