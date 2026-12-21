-- Undo 0157_scheduling_managers_view_time_off_requests (Ryan, Dec 14 2026).
-- Restores the SELECT policy as it was after 0156 (managers and above). No data change.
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
