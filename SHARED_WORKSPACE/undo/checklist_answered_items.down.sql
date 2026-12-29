-- Undo for supabase/migrations/20261229051500_checklist_answered_items.sql
-- Revert the useChecklistCompletion.ts change (and publish) BEFORE running this,
-- or the Dash checklist card will error.
DROP FUNCTION IF EXISTS public.get_checklist_answered_items(uuid, jsonb);
