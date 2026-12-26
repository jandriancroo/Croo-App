-- Undo 0168_system_alerts_location_scoping
-- Restores the 0064/0065 read rule, receipt rule, guard trigger and get_next_system_alert, then drops location_ids.
-- WARNING: dropping the column loses any saved location scopes; scoped alerts become visible to everyone
-- (audience 'all'). Retire scoped alerts first if that matters.
-- Deploy the previous app build (or keep it) — the 0168 app falls back to "all locations" if the column is missing,
-- but saving a scoped draft would fail.

DROP POLICY IF EXISTS system_alerts_read ON public.system_alerts;
CREATE POLICY system_alerts_read ON public.system_alerts FOR SELECT TO authenticated USING (public.has_role_or_higher(auth.uid(), 'super_admin') OR (status = 'published' AND audience = 'all'));

DROP POLICY IF EXISTS system_alert_receipts_create ON public.system_alert_receipts;
CREATE POLICY system_alert_receipts_create ON public.system_alert_receipts FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.system_alerts a WHERE a.id = alert_id AND a.status = 'published' AND (a.audience = 'all' OR public.has_role_or_higher(auth.uid(), 'super_admin'))));

CREATE OR REPLACE FUNCTION public.get_next_system_alert() RETURNS SETOF public.system_alerts LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
 SELECT a.* FROM public.system_alerts a WHERE auth.uid() IS NOT NULL AND a.status = 'published' AND (a.audience = 'all' OR public.has_role_or_higher(auth.uid(), 'super_admin')) AND NOT EXISTS (SELECT 1 FROM public.system_alert_receipts r WHERE r.alert_id = a.id AND r.user_id = auth.uid()) ORDER BY a.published_at DESC, a.id LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.guard_system_alert_update() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF TG_OP = 'UPDATE' THEN
  NEW.created_by := OLD.created_by;
  NEW.created_at := OLD.created_at;
  IF OLD.status <> 'draft' AND (NEW.title, NEW.body, NEW.kind, NEW.audience, NEW.action_kind, NEW.action_label, NEW.action_value, NEW.video_url) IS DISTINCT FROM (OLD.title, OLD.body, OLD.kind, OLD.audience, OLD.action_kind, OLD.action_label, OLD.action_value, OLD.video_url) THEN
   RAISE EXCEPTION 'Published alerts cannot be edited. Copy to a new draft.';
  END IF;
  IF OLD.status = 'retired' AND NEW.status <> 'retired' THEN RAISE EXCEPTION 'Retired alerts cannot be republished. Copy to a new draft.'; END IF;
  IF OLD.status = 'published' AND NEW.status = 'draft' THEN RAISE EXCEPTION 'Published alerts cannot return to draft.'; END IF;
 END IF;
 IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status = 'draft') THEN NEW.published_at := now(); END IF;
 RETURN NEW;
END;
$$;

DROP FUNCTION IF EXISTS public._system_alert_in_location_scope(uuid[]);

ALTER TABLE public.system_alerts DROP CONSTRAINT IF EXISTS system_alert_test_audience_all_locations;
ALTER TABLE public.system_alerts DROP CONSTRAINT IF EXISTS system_alert_location_ids_valid;
ALTER TABLE public.system_alerts DROP COLUMN IF EXISTS location_ids;
