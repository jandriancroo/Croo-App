-- Undo for supabase/migrations/20261229051500_checklist_answered_items.sql
-- Revert the useChecklistCompletion.ts and ManagerDashboardOverlay.tsx changes (and
-- publish) BEFORE running this, or the Dash checklist card and the punch clock
-- manager screen Checklists box will error.
DROP FUNCTION IF EXISTS public.get_checklist_answered_items(uuid, jsonb);
