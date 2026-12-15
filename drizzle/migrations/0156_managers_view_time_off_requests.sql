-- 0156_managers_view_time_off_requests  (Ryan, Dec 14, 2026 — managers can see crew time-off requests)
-- Idempotent. Changes ONE policy: the SELECT policy on public.availability_requests.
-- UPDATE / INSERT / DELETE policies, triggers (0155 approval chain), functions and data are untouched.
--
-- Before: has_location_access(auth.uid(), location_id)
--         AND (auth.uid() = user_id OR is_super_admin(auth.uid()) OR has_role(auth.uid(), 'admin'))
-- After:  same, plus OR has_role(auth.uid(), 'manager')
--
-- Live has_role(uid,'manager') is true for role manager, admin, org_admin, super_admin.
-- It is NOT true for shift_manager or shift_manager_in_training (they only satisfy each other),
-- nor for team_member. So managers and above are added; shift managers and crew are not.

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
    )
  );
