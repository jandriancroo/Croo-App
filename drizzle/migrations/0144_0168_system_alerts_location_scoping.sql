-- 0168_system_alerts_location_scoping
-- Optional location scoping for system alerts (Jordan, Dec 20 2026: "I want you to do location scoping for system alerts").
--
-- system_alerts.location_ids uuid[] NULL
--   NULL            = every location (today's behavior, unchanged for every existing row)
--   {a, b, ...}     = only people assigned to at least one of those stores (public.user_locations)
-- Rules:
--   * never an empty array (ambiguous), never NULL elements
--   * audience = 'super_admin' ("Only me (test)") always keeps location_ids NULL
--   * a published / retired alert's location_ids can't be changed (same rule as title/body/audience)
-- Reads:
--   * super admins still see every draft / published / retired alert (admin manager unchanged)
--   * everyone else: published + audience 'all' + (no location scope OR assigned to one of the scoped stores)
--   * get_next_system_alert (Dash popup) and the receipt insert use the same rule
-- No push / email is sent for system alerts (no trigger, cron job or edge function reads system_alerts),
-- so nothing else needs changing.
--
-- Undo: SHARED_WORKSPACE/undo/0168_system_alerts_location_scoping.down.sql

ALTER TABLE public.system_alerts ADD COLUMN IF NOT EXISTS location_ids uuid[] NULL;

ALTER TABLE public.system_alerts DROP CONSTRAINT IF EXISTS system_alert_location_ids_valid;
ALTER TABLE public.system_alerts ADD CONSTRAINT system_alert_location_ids_valid
  CHECK (location_ids IS NULL OR (cardinality(location_ids) > 0 AND array_position(location_ids, NULL) IS NULL));

ALTER TABLE public.system_alerts DROP CONSTRAINT IF EXISTS system_alert_test_audience_all_locations;
ALTER TABLE public.system_alerts ADD CONSTRAINT system_alert_test_audience_all_locations
  CHECK (audience <> 'super_admin' OR location_ids IS NULL);

COMMENT ON COLUMN public.system_alerts.location_ids IS
  'Optional location scope. NULL = all locations. Otherwise only users with a user_locations row at one of these stores see the alert (super admins always see all).';

-- Published alerts: location scope is locked like the other content fields.
CREATE OR REPLACE FUNCTION public.guard_system_alert_update() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF TG_OP = 'UPDATE' THEN
  NEW.created_by := OLD.created_by;
  NEW.created_at := OLD.created_at;
  IF OLD.status <> 'draft' AND (NEW.title, NEW.body, NEW.kind, NEW.audience, NEW.action_kind, NEW.action_label, NEW.action_value, NEW.video_url, NEW.location_ids) IS DISTINCT FROM (OLD.title, OLD.body, OLD.kind, OLD.audience, OLD.action_kind, OLD.action_label, OLD.action_value, OLD.video_url, OLD.location_ids) THEN
   RAISE EXCEPTION 'Published alerts cannot be edited. Copy to a new draft.';
  END IF;
  IF OLD.status = 'retired' AND NEW.status <> 'retired' THEN RAISE EXCEPTION 'Retired alerts cannot be republished. Copy to a new draft.'; END IF;
  IF OLD.status = 'published' AND NEW.status = 'draft' THEN RAISE EXCEPTION 'Published alerts cannot return to draft.'; END IF;
 END IF;
 IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status = 'draft') THEN NEW.published_at := now(); END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_system_alert_update() FROM PUBLIC, anon, authenticated;

-- THE location-scope rule (one place): no scope, or the signed-in user is assigned to one of the stores.
CREATE OR REPLACE FUNCTION public._system_alert_in_location_scope(_location_ids uuid[])
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT _location_ids IS NULL
    OR EXISTS (
      SELECT 1 FROM public.user_locations ul
      WHERE ul.user_id = auth.uid()
        AND ul.location_id = ANY (_location_ids)
    )
$$;
REVOKE ALL ON FUNCTION public._system_alert_in_location_scope(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._system_alert_in_location_scope(uuid[]) TO authenticated, service_role;

DROP POLICY IF EXISTS system_alerts_read ON public.system_alerts;
CREATE POLICY system_alerts_read ON public.system_alerts FOR SELECT TO authenticated USING (
  public.has_role_or_higher(auth.uid(), 'super_admin')
  OR (status = 'published' AND audience = 'all' AND public._system_alert_in_location_scope(location_ids))
);

DROP POLICY IF EXISTS system_alert_receipts_create ON public.system_alert_receipts;
CREATE POLICY system_alert_receipts_create ON public.system_alert_receipts FOR INSERT TO authenticated WITH CHECK (
  user_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.system_alerts a
    WHERE a.id = alert_id AND a.status = 'published'
      AND (public.has_role_or_higher(auth.uid(), 'super_admin')
           OR (a.audience = 'all' AND public._system_alert_in_location_scope(a.location_ids)))
  )
);

CREATE OR REPLACE FUNCTION public.get_next_system_alert() RETURNS SETOF public.system_alerts LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
 SELECT a.* FROM public.system_alerts a WHERE auth.uid() IS NOT NULL AND a.status = 'published' AND (a.audience = 'all' OR public.has_role_or_higher(auth.uid(), 'super_admin')) AND (public.has_role_or_higher(auth.uid(), 'super_admin') OR public._system_alert_in_location_scope(a.location_ids)) AND NOT EXISTS (SELECT 1 FROM public.system_alert_receipts r WHERE r.alert_id = a.id AND r.user_id = auth.uid()) ORDER BY a.published_at DESC, a.id LIMIT 1;
$$;
