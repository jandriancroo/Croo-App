-- Undo for drizzle/migrations/0145_punch_clock_store_birthdays.sql
-- The tablet app falls back to its old read (empty on paired tablets) when this function is missing.
DROP FUNCTION IF EXISTS public.punch_clock_store_birthdays(uuid);
