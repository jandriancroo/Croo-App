-- Checklist reads: check store access once per query, not once per row.
-- Jordan approved 12/28 ~8:33 PM PT: "make the changes, and then I want you to test them".
--
-- Cause: the SELECT policies on checklist_submissions and checklist_responses call
--   (SELECT has_location_access(auth.uid(), <row>.location_id))
-- The SELECT wrapper does not help, because location_id changes every row, so the
-- check runs per row (and twice per response: once in the responses policy, once in
-- the submissions policy on the inner lookup). Live 12/28, one manager reading one
-- store's month of checklist answers (1,669 rows): 378 ms with the policies, 2 ms without.
--
-- Fix: public.my_location_ids() returns the caller's own store list once
-- (same three paths as has_location_access: super admin = every store, assigned
-- stores in user_locations, every store in an org where the caller is org admin).
-- The policies compare each row's location_id against that list.
-- Who can see what is unchanged. Checked live before shipping: 376 users x 23 stores,
-- the new list and has_location_access agreed on all 8,648 pairs.
-- Only the two SELECT policies change. INSERT/UPDATE/DELETE policies, the punch
-- device read policy, and has_location_access itself are untouched.
--
-- Index: the planner was mixing the created_at index with the submission index and
-- reading ~17,000 index entries per submission. One (submission_id, created_at) index
-- serves both filters directly and replaces the two identical submission_id indexes.
--
-- Undo: SHARED_WORKSPACE/undo/checklist_read_check_once.down.sql

CREATE OR REPLACE FUNCTION public.my_location_ids()
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(array_agg(DISTINCT x.id), '{}'::uuid[])
  FROM (
    SELECT l.id FROM public.locations l
    WHERE public.is_super_admin(auth.uid())
    UNION
    SELECT ul.location_id FROM public.user_locations ul
    WHERE ul.user_id = auth.uid()
    UNION
    SELECT l.id
    FROM public.locations l
    JOIN public.organization_members om ON om.organization_id = l.organization_id
    WHERE om.user_id = auth.uid() AND om.org_role = 'admin'
  ) x
$function$;

-- Takes no arguments: it only ever answers for the signed-in caller.
-- anon keeps execute so anonymous reads still return zero rows instead of erroring.
REVOKE ALL ON FUNCTION public.my_location_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_location_ids() TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Users can view submissions at their locations" ON public.checklist_submissions;
CREATE POLICY "Users can view submissions at their locations"
  ON public.checklist_submissions FOR SELECT TO public
  USING (location_id = ANY ((SELECT public.my_location_ids())::uuid[]));

DROP POLICY IF EXISTS "Users can view responses at their locations" ON public.checklist_responses;
CREATE POLICY "Users can view responses at their locations"
  ON public.checklist_responses FOR SELECT TO public
  USING (EXISTS (
    SELECT 1 FROM public.checklist_submissions cs
    WHERE cs.id = checklist_responses.submission_id
      AND cs.location_id = ANY ((SELECT public.my_location_ids())::uuid[])
  ));

CREATE INDEX IF NOT EXISTS idx_checklist_responses_submission_created
  ON public.checklist_responses (submission_id, created_at);
DROP INDEX IF EXISTS public.idx_checklist_responses_submission;
DROP INDEX IF EXISTS public.idx_checklist_responses_submission_id;

ANALYZE public.checklist_responses;
ANALYZE public.checklist_submissions;
