-- 0161: Andy security piggyback (Dec 15 2026).
-- "Admins can manage location settings" let ANY admin edit ANY store's settings,
-- including stores in other orgs. Now an admin must also have access to that store
-- (assigned store, org admin of its org, or super admin).
-- Pre-check (SELECT only, live): all 16 admins, 18 org admins and 1 super admin pass
-- has_role(...,'admin'); every admin/org admin keeps access to each store they are
-- assigned to or run as org admin (66/66 assigned pairs true; Johnny Tellez -> Hayward
-- via Coop's org admin). The old policy applied to PUBLIC; kept as PUBLIC so the
-- only change is the store check.
DROP POLICY IF EXISTS "Admins can manage location settings" ON public.location_settings;
CREATE POLICY "Admins can manage location settings" ON public.location_settings
FOR ALL
USING (has_role(auth.uid(),'admin'::app_role) AND (has_role(auth.uid(),'super_admin'::app_role) OR has_location_access(auth.uid(), location_id)))
WITH CHECK (has_role(auth.uid(),'admin'::app_role) AND (has_role(auth.uid(),'super_admin'::app_role) OR has_location_access(auth.uid(), location_id)));
