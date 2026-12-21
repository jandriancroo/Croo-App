-- Undo 0156_managers_view_time_off_requests (Ryan, Dec 14 2026).
-- Restores the SELECT policy exactly as it was live before 0156. No data change.
DROP POLICY IF EXISTS "Users can view availability requests at their locations" ON public.availability_requests;
CREATE POLICY "Users can view availability requests at their locations"
  ON public.availability_requests
  FOR SELECT
  USING (
    has_location_access(auth.uid(), location_id)
    AND (
      (auth.uid() = user_id)
      OR is_super_admin(auth.uid())
      OR has_role(auth.uid(), 'admin'::app_role)
    )
  );
