-- Undo for supabase/migrations/20261229044500_checklist_read_check_once.sql
-- Restores the exact SELECT policies and indexes that were live on 12/28/2026.

DROP POLICY IF EXISTS "Users can view submissions at their locations" ON public.checklist_submissions;
CREATE POLICY "Users can view submissions at their locations"
  ON public.checklist_submissions FOR SELECT TO public
  USING ((SELECT has_location_access(auth.uid(), checklist_submissions.location_id) AS has_location_access));

DROP POLICY IF EXISTS "Users can view responses at their locations" ON public.checklist_responses;
CREATE POLICY "Users can view responses at their locations"
  ON public.checklist_responses FOR SELECT TO public
  USING (EXISTS (
    SELECT 1 FROM checklist_submissions cs
    WHERE cs.id = checklist_responses.submission_id
      AND (SELECT has_location_access(auth.uid(), cs.location_id) AS has_location_access)
  ));

CREATE INDEX IF NOT EXISTS idx_checklist_responses_submission ON public.checklist_responses (submission_id);
CREATE INDEX IF NOT EXISTS idx_checklist_responses_submission_id ON public.checklist_responses (submission_id);
DROP INDEX IF EXISTS public.idx_checklist_responses_submission_created;

DROP FUNCTION IF EXISTS public.my_location_ids();
