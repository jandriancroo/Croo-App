-- 0157_scheduling_managers_view_time_off_requests  (Ryan, Dec 14, 2026 — scheduling managers can VIEW crew time-off requests)
-- Idempotent. Changes ONE policy: the SELECT policy on public.availability_requests.
-- UPDATE / INSERT policies, the 0155 approval-chain triggers, functions and data are untouched.
--
-- Jordan's rule: scheduling managers can VIEW requests at their stores, but NOT approve or deny.
-- Approval stays blocked: availability_approval_role_rank('scheduling_manager') = 8, and
-- can_review_availability_request needs reviewer rank <= 5; the UPDATE policy only allows
-- has_role admin or has_role manager, neither of which scheduling_manager satisfies.
--
-- Store scope: the scheduling_manager term sits INSIDE the OR group, and repeats
-- has_location_access (Andy) so it can never apply outside the user's stores.
--
-- Before: has_location_access(...) AND (own OR super_admin OR has_role admin OR has_role manager)
-- After:  same, plus OR (has_role scheduling_manager AND has_location_access(...))

DROP POLICY IF EXISTS "Users can view availability requests at their locations" ON public.availability_requests;
CREATE POLICY "Users can view availability requests at their locations"
  ON public.availability_requests
  FOR SELECT
  USING (
    has_location_access(auth.uid(), availability_requests.location_id)
    AND (
      (auth.uid() = user_id)
      OR is_super_admin(auth.uid())
      OR has_role(auth.uid(), 'admin'::app_role)
      OR has_role(auth.uid(), 'manager'::app_role)
      OR (
        has_role(auth.uid(), 'scheduling_manager'::app_role)
        AND has_location_access(auth.uid(), availability_requests.location_id)
      )
    )
  );
