-- Undo 0161: restore the previous policy exactly as it was live before
-- (PERMISSIVE, FOR ALL, TO PUBLIC, plain admin-role check).
DROP POLICY IF EXISTS "Admins can manage location settings" ON public.location_settings;
CREATE POLICY "Admins can manage location settings" ON public.location_settings
AS PERMISSIVE FOR ALL TO PUBLIC
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
