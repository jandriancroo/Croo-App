-- 0145: Off-the-clock mode ("DND") + per-person alerts list.
-- NOT applied by this file's author. Apply only with Jordan's yes. Undo: SHARED_WORKSPACE/undo/0145_dnd_mode.down.sql
-- 1) role_dnd_settings: per organization + role switch. No row = off (new orgs start off). Only super/org admins change it.
-- 2) notification_inbox: one headline row per person per alert (held by DND or not). Own rows only.
-- 3) _shift_offer_push: add data.kind so "claim needs approval" (blocked) is told apart from "up for grabs" (safe).
-- 4) DDM Pizza switched ON from the start for admin and every role below it.

CREATE TABLE IF NOT EXISTS public.role_dnd_settings (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  role text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (organization_id, role),
  CONSTRAINT role_dnd_not_owner_roles CHECK (role NOT IN ('org_admin','super_admin'))
);
ALTER TABLE public.role_dnd_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read role dnd" ON public.role_dnd_settings FOR SELECT TO authenticated
  USING (is_super_admin(auth.uid()) OR is_org_member(auth.uid(), organization_id));
-- Deliberately NOT plain admins: a GM must not be able to switch their own protection off.
CREATE POLICY "Owners insert role dnd" ON public.role_dnd_settings FOR INSERT TO authenticated
  WITH CHECK (is_super_admin(auth.uid()) OR is_org_admin(auth.uid(), organization_id));
CREATE POLICY "Owners update role dnd" ON public.role_dnd_settings FOR UPDATE TO authenticated
  USING (is_super_admin(auth.uid()) OR is_org_admin(auth.uid(), organization_id))
  WITH CHECK (is_super_admin(auth.uid()) OR is_org_admin(auth.uid(), organization_id));
CREATE POLICY "Owners delete role dnd" ON public.role_dnd_settings FOR DELETE TO authenticated
  USING (is_super_admin(auth.uid()) OR is_org_admin(auth.uid(), organization_id));

CREATE OR REPLACE FUNCTION public.set_role_dnd_audit() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN NEW.updated_at := now(); NEW.updated_by := auth.uid(); RETURN NEW; END $$;
CREATE TRIGGER trg_role_dnd_audit BEFORE INSERT OR UPDATE ON public.role_dnd_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_role_dnd_audit();

CREATE TABLE IF NOT EXISTS public.notification_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  notification_type text NOT NULL,
  headline text NOT NULL,            -- push title only; never private details
  link_url text,                     -- in-app path only (starts with /)
  location_id uuid,
  held boolean NOT NULL DEFAULT false, -- true = DND kept it off the phone/email
  dedupe_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz,
  UNIQUE (user_id, dedupe_key)
);
CREATE INDEX IF NOT EXISTS notification_inbox_user_created ON public.notification_inbox (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS notification_inbox_user_unseen ON public.notification_inbox (user_id) WHERE seen_at IS NULL;
ALTER TABLE public.notification_inbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Read own inbox" ON public.notification_inbox FOR SELECT TO authenticated USING (user_id = auth.uid());
-- No client INSERT/UPDATE/DELETE policies: the server writes rows; people mark seen through the function below.

CREATE OR REPLACE FUNCTION public.mark_inbox_seen(_ids uuid[] DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  UPDATE notification_inbox SET seen_at = now()
  WHERE user_id = auth.uid() AND seen_at IS NULL AND (_ids IS NULL OR id = ANY(_ids));
$f$;
REVOKE ALL ON FUNCTION public.mark_inbox_seen(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_inbox_seen(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.my_dnd_on() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  SELECT EXISTS (
    SELECT 1 FROM role_dnd_settings d
    JOIN user_roles ur ON ur.user_id = auth.uid() AND ur.role::text = d.role
    WHERE d.enabled AND is_org_member(auth.uid(), d.organization_id)
  ) AND NOT EXISTS (
    SELECT 1 FROM user_roles WHERE user_id = auth.uid() AND role::text IN ('org_admin','super_admin')
  );
$f$;
REVOKE ALL ON FUNCTION public.my_dnd_on() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_dnd_on() TO authenticated;

-- 3) shift offer alert now carries data.kind
CREATE OR REPLACE FUNCTION public._shift_offer_push(_offer_id uuid, _kind text, _claimer uuid DEFAULT NULL, _dedup_suffix text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  o record; s record; loc uuid; pos text; when_txt text; owner_name text; claimer_name text;
  ids uuid[]; ttl text; bod text;
BEGIN
  SELECT * INTO o FROM shift_offers WHERE id = _offer_id;
  IF o IS NULL THEN RETURN; END IF;
  SELECT ss.*, sc.location_id AS loc_id INTO s FROM scheduled_shifts ss JOIN schedules sc ON sc.id = ss.schedule_id WHERE ss.id = o.shift_id;
  IF s IS NULL THEN RETURN; END IF;
  loc := s.loc_id;
  SELECT position INTO pos FROM shift_templates WHERE id = s.template_id;
  when_txt := to_char(s.shift_date, 'Dy, Mon FMDD') || ' ' || ltrim(to_char(s.start_time, 'FMHH12:MI AM')) || '–' || ltrim(to_char(s.end_time, 'FMHH12:MI AM'));
  SELECT coalesce(nullif(full_name,''),'A teammate') INTO owner_name FROM profiles WHERE id = o.offered_by_user_id;
  SELECT coalesce(nullif(full_name,''),'Someone') INTO claimer_name FROM profiles WHERE id = _claimer;

  IF _kind = 'offered' THEN
    SELECT array_agg(DISTINCT ul.user_id) INTO ids FROM user_locations ul
      WHERE ul.location_id = loc
        AND NOT (ul.user_id = o.offered_by_user_id AND coalesce(auth.uid(), o.offered_by_user_id) = o.offered_by_user_id);
    ttl := 'Shift up for grabs';
    bod := coalesce(owner_name,'A teammate') || '''s ' || coalesce(pos || ' ', '') || 'shift ' || when_txt || ' is open. Tap to claim.';
  ELSIF _kind = 'claimed' THEN
    SELECT array_agg(DISTINCT ul.user_id) INTO ids FROM user_locations ul JOIN user_roles ur ON ur.user_id = ul.user_id
      WHERE ul.location_id = loc AND ur.role IN ('manager','general_manager','admin','org_admin','brand_admin','super_admin')
        AND ul.user_id <> _claimer;
    ttl := 'Shift pickup needs approval';
    bod := coalesce(claimer_name,'Someone') || ' wants ' || coalesce(owner_name,'a teammate') || '''s shift ' || when_txt || '.';
  ELSIF _kind = 'approved_owner' THEN
    ids := ARRAY[o.offered_by_user_id];
    ttl := 'Your shift is covered';
    bod := 'Your shift ' || when_txt || ' was picked up by ' || coalesce(claimer_name,'a teammate') || '.';
  ELSIF _kind = 'approved_claimer' THEN
    ids := ARRAY[_claimer];
    ttl := 'Shift Claim Approved!';
    bod := 'You''re on for ' || when_txt || '. It shows on your schedule once it''s published.';
  ELSIF _kind = 'lost_claimer' THEN
    -- Everyone else who raised a hand; _claimer is the winner.
    SELECT array_agg(DISTINCT c.user_id) INTO ids FROM shift_offer_claims c
      WHERE c.shift_offer_id = _offer_id AND c.user_id IS DISTINCT FROM _claimer;
    ttl := 'Shift went to someone else';
    bod := 'Thanks for offering to pick up ' || when_txt || '. It went to a teammate this time.';
  END IF;

  ids := array_remove(ids, NULL);
  IF ids IS NULL OR array_length(ids,1) IS NULL THEN RETURN; END IF;

  INSERT INTO alert_queue (alert_type, dedup_key, location_id, payload)
  VALUES ('shift_offer', 'shift_offer:' || _kind || ':' || _offer_id || ':' || coalesce(_claimer::text,'') || _dedup_suffix, loc,
    jsonb_build_object('user_ids', to_jsonb(ids), 'title', ttl, 'body', bod, 'notification_type', 'shift_approvals',
      'data', jsonb_build_object('type','shift_offer','kind',_kind,'offer_id',_offer_id,'shift_id',o.shift_id,'url','/messages')))  -- /messages opens on the feed; the Shift Swaps bar sits at its top
  ON CONFLICT (dedup_key) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public._shift_offer_push(uuid,text,uuid,text) FROM PUBLIC, anon, authenticated;

-- DDM Pizza: ON for admin and every role below. Owner roles (org_admin, super_admin) are never held.
INSERT INTO public.role_dnd_settings (organization_id, role, enabled)
SELECT 'e3ccd1b4-a3dc-44bf-8914-3f17ef5641f2'::uuid, r, true
FROM unnest(ARRAY['admin','general_manager','manager','scheduling_manager','shift_manager','shift_manager_in_training','team_member']) AS r
WHERE EXISTS (SELECT 1 FROM public.organizations WHERE id = 'e3ccd1b4-a3dc-44bf-8914-3f17ef5641f2')
ON CONFLICT (organization_id, role) DO UPDATE SET enabled = true;
