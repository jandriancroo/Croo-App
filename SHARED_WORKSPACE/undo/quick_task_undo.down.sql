-- Undo for supabase/migrations/20261229170000_quick_task_undo.sql
-- Removes the undo function. Existing completion policies are untouched by the migration,
-- so nothing else needs restoring. Completed/undone rows are data and are not changed here.
DROP FUNCTION IF EXISTS public.undo_dash_quick_task(text, uuid);
