-- Undo 0170_system_alerts_schedule_and_roles
-- Restores the exact 0168 state: 0168 read rule, receipt rule, guard trigger and get_next_system_alert,
-- then drops min_role, scheduled_for and the 0170 helpers. Location scoping (0168) is untouched.
--
-- WARNING: any alert that is still SCHEDULED (published with scheduled_for in the future) becomes visible
-- right away under the 0168 rules, and role-scoped alerts become visible to every role in their location scope.
-- Retire (cancel) future scheduled alerts and role-scoped alerts BEFORE running this.
-- Deploy the previous app build too; the 0170 app tolerates the missing columns only for unscoped, unscheduled saves.

-- Future scheduled alerts: nothing to convert automatically; see the warning above.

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

-- 0168 guard trigger, verbatim.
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

DROP FUNCTION IF EXISTS public._system_alert_in_role_scope(text);
DROP FUNCTION IF EXISTS public._system_alert_is_live(text, timestamptz);

ALTER TABLE public.system_alerts DROP CONSTRAINT IF EXISTS system_alert_test_audience_all_roles;
ALTER TABLE public.system_alerts DROP CONSTRAINT IF EXISTS system_alert_min_role_valid;
ALTER TABLE public.system_alerts DROP COLUMN IF EXISTS min_role;
ALTER TABLE public.system_alerts DROP COLUMN IF EXISTS scheduled_for;
