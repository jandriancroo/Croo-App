-- 0170_system_alerts_schedule_and_roles
-- System alerts: role scoping + scheduled publish (Jordan, Dec 20 2026: "we need scoping to location and role",
-- "might wanna add scheduling so I can plan them"). Builds on 0168 (location scoping), which stays as is.
--
-- system_alerts.min_role text NULL  (role scope, uses public.has_role_or_higher, the app's role hierarchy)
--   NULL       = everyone (today's behavior, every existing row unchanged)
--   'manager'  = Managers & up  (manager, general_manager, admin, org_admin, fbc, brand_admin, super_admin)
--   'admin'    = Admins & Owners (admin, org_admin, fbc, brand_admin, super_admin)
--   Shift managers, shift managers in training, scheduling managers and team members count as Everyone only.
--
-- system_alerts.scheduled_for timestamptz NULL  (scheduled publish)
--   NULL                      = goes live the moment it is shipped (today's behavior)
--   future time + 'published' = shipped but SCHEDULED: hidden from everyone except super admins until that time
--   past time                 = live (same as NULL)
--   No cron job: visibility is checked against now() every time alerts are read.
--   published_at = the time the alert goes live (scheduled_for when scheduled ahead), so the Dash popup
--   order (published_at DESC) shows scheduled alerts by when they actually went live.
--
-- Rules enforced here:
--   * audience 'super_admin' ("Only me (test)") keeps min_role NULL
--   * scheduled_for can't be set in the past (5 minute grace for clock skew); an unchanged value is fine
--   * live alert (published and due): content, location/role scope and schedule are locked, can't go back to draft
--   * scheduled alert (published, future): content stays locked, but a super admin can reschedule it
--     (change scheduled_for), move it back to draft to edit it, or retire (cancel) it
--   * moving a scheduled alert back to draft clears published_at; the saved scheduled_for stays on the draft
--
-- Undo: SHARED_WORKSPACE/undo/0170_system_alerts_schedule_and_roles.down.sql

ALTER TABLE public.system_alerts ADD COLUMN IF NOT EXISTS min_role text NULL;
ALTER TABLE public.system_alerts ADD COLUMN IF NOT EXISTS scheduled_for timestamptz NULL;

ALTER TABLE public.system_alerts DROP CONSTRAINT IF EXISTS system_alert_min_role_valid;
ALTER TABLE public.system_alerts ADD CONSTRAINT system_alert_min_role_valid
  CHECK (min_role IS NULL OR min_role IN ('manager', 'admin'));

ALTER TABLE public.system_alerts DROP CONSTRAINT IF EXISTS system_alert_test_audience_all_roles;
ALTER TABLE public.system_alerts ADD CONSTRAINT system_alert_test_audience_all_roles
  CHECK (audience <> 'super_admin' OR min_role IS NULL);

COMMENT ON COLUMN public.system_alerts.min_role IS
  'Optional role scope. NULL = everyone. manager = Managers & up, admin = Admins & Owners (public.has_role_or_higher). Super admins always see all.';
COMMENT ON COLUMN public.system_alerts.scheduled_for IS
  'Optional scheduled publish time. A published alert with scheduled_for in the future is hidden from non-super-admins until then. NULL = live on ship.';

-- Guard trigger: locks live alerts, lets future scheduled alerts be rescheduled / unscheduled / cancelled.
CREATE OR REPLACE FUNCTION public.guard_system_alert_update() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  was_live boolean;
  was_scheduled boolean;
BEGIN
 IF TG_OP = 'UPDATE' THEN
  NEW.created_by := OLD.created_by;
  NEW.created_at := OLD.created_at;
  was_scheduled := OLD.status = 'published' AND OLD.scheduled_for IS NOT NULL AND OLD.scheduled_for > now();
  was_live := OLD.status = 'published' AND NOT was_scheduled;

  IF OLD.status = 'retired' THEN
   IF NEW.status <> 'retired' THEN RAISE EXCEPTION 'Retired alerts cannot be republished. Copy to a new draft.'; END IF;
   IF (NEW.title, NEW.body, NEW.kind, NEW.audience, NEW.action_kind, NEW.action_label, NEW.action_value, NEW.video_url, NEW.location_ids, NEW.min_role, NEW.scheduled_for)
      IS DISTINCT FROM (OLD.title, OLD.body, OLD.kind, OLD.audience, OLD.action_kind, OLD.action_label, OLD.action_value, OLD.video_url, OLD.location_ids, OLD.min_role, OLD.scheduled_for) THEN
    RAISE EXCEPTION 'Published alerts cannot be edited. Copy to a new draft.';
   END IF;
  ELSIF was_live THEN
   IF (NEW.title, NEW.body, NEW.kind, NEW.audience, NEW.action_kind, NEW.action_label, NEW.action_value, NEW.video_url, NEW.location_ids, NEW.min_role, NEW.scheduled_for)
      IS DISTINCT FROM (OLD.title, OLD.body, OLD.kind, OLD.audience, OLD.action_kind, OLD.action_label, OLD.action_value, OLD.video_url, OLD.location_ids, OLD.min_role, OLD.scheduled_for) THEN
    RAISE EXCEPTION 'Published alerts cannot be edited. Copy to a new draft.';
   END IF;
   IF NEW.status = 'draft' THEN RAISE EXCEPTION 'Published alerts cannot return to draft.'; END IF;
  ELSIF was_scheduled THEN
   -- Nobody has seen it yet: reschedule, move back to draft, or cancel (retire). Content stays locked.
   IF (NEW.title, NEW.body, NEW.kind, NEW.audience, NEW.action_kind, NEW.action_label, NEW.action_value, NEW.video_url, NEW.location_ids, NEW.min_role)
      IS DISTINCT FROM (OLD.title, OLD.body, OLD.kind, OLD.audience, OLD.action_kind, OLD.action_label, OLD.action_value, OLD.video_url, OLD.location_ids, OLD.min_role) THEN
    RAISE EXCEPTION 'Scheduled alerts cannot be edited. Move it back to draft first.';
   END IF;
   IF NEW.status NOT IN ('published', 'draft', 'retired') THEN RAISE EXCEPTION 'Invalid status.'; END IF;
   IF NEW.status = 'draft' THEN NEW.published_at := NULL; END IF;
   IF NEW.status = 'published' AND NEW.scheduled_for IS DISTINCT FROM OLD.scheduled_for THEN
    NEW.published_at := COALESCE(NEW.scheduled_for, now());
   END IF;
  END IF;
 END IF;

 -- Schedule can't be set in the past when it is new or changed.
 IF NEW.scheduled_for IS NOT NULL
    AND (TG_OP = 'INSERT' OR NEW.scheduled_for IS DISTINCT FROM OLD.scheduled_for)
    AND NEW.scheduled_for < now() - interval '5 minutes' THEN
  RAISE EXCEPTION 'Pick a schedule time in the future.';
 END IF;

 IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status = 'draft') THEN
  NEW.published_at := CASE WHEN NEW.scheduled_for IS NOT NULL AND NEW.scheduled_for > now() THEN NEW.scheduled_for ELSE now() END;
 END IF;
 RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.guard_system_alert_update() FROM PUBLIC, anon, authenticated;

-- THE role-scope rule (one place).
CREATE OR REPLACE FUNCTION public._system_alert_in_role_scope(_min_role text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT _min_role IS NULL OR public.has_role_or_higher(auth.uid(), _min_role)
$$;
REVOKE ALL ON FUNCTION public._system_alert_in_role_scope(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._system_alert_in_role_scope(text) TO authenticated, service_role;

-- THE live rule (one place): shipped, and its scheduled time (if any) has arrived.
CREATE OR REPLACE FUNCTION public._system_alert_is_live(_status text, _scheduled_for timestamptz)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT _status = 'published' AND (_scheduled_for IS NULL OR _scheduled_for <= now())
$$;
REVOKE ALL ON FUNCTION public._system_alert_is_live(text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._system_alert_is_live(text, timestamptz) TO authenticated, service_role;

DROP POLICY IF EXISTS system_alerts_read ON public.system_alerts;
CREATE POLICY system_alerts_read ON public.system_alerts FOR SELECT TO authenticated USING (
  public.has_role_or_higher(auth.uid(), 'super_admin')
  OR (public._system_alert_is_live(status, scheduled_for)
      AND audience = 'all'
      AND public._system_alert_in_location_scope(location_ids)
      AND public._system_alert_in_role_scope(min_role))
);

DROP POLICY IF EXISTS system_alert_receipts_create ON public.system_alert_receipts;
CREATE POLICY system_alert_receipts_create ON public.system_alert_receipts FOR INSERT TO authenticated WITH CHECK (
  user_id = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.system_alerts a
    WHERE a.id = alert_id
      AND public._system_alert_is_live(a.status, a.scheduled_for)
      AND (public.has_role_or_higher(auth.uid(), 'super_admin')
           OR (a.audience = 'all'
               AND public._system_alert_in_location_scope(a.location_ids)
               AND public._system_alert_in_role_scope(a.min_role)))
  )
);

CREATE OR REPLACE FUNCTION public.get_next_system_alert() RETURNS SETOF public.system_alerts LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
 SELECT a.* FROM public.system_alerts a
 WHERE auth.uid() IS NOT NULL
   AND public._system_alert_is_live(a.status, a.scheduled_for)
   AND (a.audience = 'all' OR public.has_role_or_higher(auth.uid(), 'super_admin'))
   AND (public.has_role_or_higher(auth.uid(), 'super_admin')
        OR (public._system_alert_in_location_scope(a.location_ids)
            AND public._system_alert_in_role_scope(a.min_role)))
   AND NOT EXISTS (SELECT 1 FROM public.system_alert_receipts r WHERE r.alert_id = a.id AND r.user_id = auth.uid())
 ORDER BY a.published_at DESC, a.id LIMIT 1;
$$;
