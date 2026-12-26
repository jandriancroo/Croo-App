-- 0174 Direct shift offer (Pool or one person). Scope: SHARED_WORKSPACE/schedule/direct-shift-offer-scope.md
-- Locked by Jordan Dec 17 2026:
--   1. A direct offer is hidden from everyone except the person offered, the offerer, and managers.
--   2. On deny, the ping goes to the offerer only (not managers); managers still see the card in Chat as passed/denied.
-- Andy security piggyback (Dec 25 2026):
--   A. Revoke unsafe grants on shift_offers and the new history table (anon ALL, authenticated TRUNCATE).
--   B. Tighten claim UPDATE policy + claim INSERT policy: direct-offer claims only by the targeted person;
--      pool claims stay location-scoped.
-- Additive. Existing offers get offer_target = 'pool' and behave exactly as before.
-- NOT APPLIED. Lovable applies this only when Jordan names the ship.
-- Number note: 0173 is used by an uncommitted local file on ryan/tech-master-list, so this takes 0174.

-- ---------- 1) Columns ----------
ALTER TABLE public.shift_offers ADD COLUMN IF NOT EXISTS offer_target text NOT NULL DEFAULT 'pool';
ALTER TABLE public.shift_offers ADD COLUMN IF NOT EXISTS offered_to_user_id uuid REFERENCES public.profiles(id);
ALTER TABLE public.shift_offers ADD COLUMN IF NOT EXISTS direct_state text;
ALTER TABLE public.shift_offers ADD COLUMN IF NOT EXISTS direct_action_by_user_id uuid REFERENCES public.profiles(id);
ALTER TABLE public.shift_offers ADD COLUMN IF NOT EXISTS direct_action_role text;
ALTER TABLE public.shift_offers ADD COLUMN IF NOT EXISTS direct_seq integer NOT NULL DEFAULT 0;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_offers_offer_target_check') THEN
    ALTER TABLE public.shift_offers ADD CONSTRAINT shift_offers_offer_target_check CHECK (offer_target IN ('pool','direct'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_offers_direct_state_check') THEN
    ALTER TABLE public.shift_offers ADD CONSTRAINT shift_offers_direct_state_check CHECK (direct_state IS NULL OR direct_state IN ('pending','declined','claimed'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'shift_offers_direct_action_role_check') THEN
    ALTER TABLE public.shift_offers ADD CONSTRAINT shift_offers_direct_action_role_check CHECK (direct_action_role IS NULL OR direct_action_role IN ('recipient','manager'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_shift_offers_offered_to ON public.shift_offers (offered_to_user_id) WHERE offer_target = 'direct';

-- ---------- 2) Redirect history (redirects reuse the same shift_offers row; the trail lives here) ----------
CREATE TABLE IF NOT EXISTS public.shift_offer_direct_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES public.shift_offers(id) ON DELETE CASCADE,
  to_user_id uuid REFERENCES public.profiles(id),
  action text NOT NULL CHECK (action IN ('offered','declined','redirected','to_pool','claimed','assigned')),
  actor_user_id uuid REFERENCES public.profiles(id),
  actor_is_manager boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_shift_offer_direct_history_offer ON public.shift_offer_direct_history (offer_id, created_at);
ALTER TABLE public.shift_offer_direct_history ENABLE ROW LEVEL SECURITY;

-- ---------- 3) Helpers ----------
-- Store of an offer (NULL if the shift is gone).
CREATE OR REPLACE FUNCTION public._shift_offer_location(_offer_id uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT sc.location_id FROM shift_offers o
  JOIN scheduled_shifts ss ON ss.id = o.shift_id
  JOIN schedules sc ON sc.id = ss.schedule_id
  WHERE o.id = _offer_id
$$;
REVOKE ALL ON FUNCTION public._shift_offer_location(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._shift_offer_location(uuid) TO authenticated;

-- Can _user_id see this offer? Pool: anyone with access to the store (unchanged rule).
-- Direct: the current recipient, the offerer, or manager+ at the store.
CREATE OR REPLACE FUNCTION public._can_see_shift_offer(_offer_id uuid, _user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE
    WHEN _user_id IS NULL THEN false
    WHEN o.offer_target IS DISTINCT FROM 'direct' THEN public.has_location_access(_user_id, sc.location_id)
    ELSE o.offered_to_user_id = _user_id
      OR o.offered_by_user_id = _user_id
      OR (public._is_shift_manager_plus(_user_id) AND public.has_location_access(_user_id, sc.location_id))
  END
  FROM shift_offers o
  JOIN scheduled_shifts ss ON ss.id = o.shift_id
  JOIN schedules sc ON sc.id = ss.schedule_id
  WHERE o.id = _offer_id
$$;
REVOKE ALL ON FUNCTION public._can_see_shift_offer(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._can_see_shift_offer(uuid, uuid) TO authenticated;

-- ---------- 4) Read rules ----------
DROP POLICY IF EXISTS "Users can view shift offers at their locations" ON public.shift_offers;
CREATE POLICY "Users can view shift offers at their locations"
  ON public.shift_offers FOR SELECT TO authenticated
  USING (public._can_see_shift_offer(id, auth.uid()));

DROP POLICY IF EXISTS "Direct offer history visible with its offer" ON public.shift_offer_direct_history;
CREATE POLICY "Direct offer history visible with its offer"
  ON public.shift_offer_direct_history FOR SELECT TO authenticated
  USING (public._can_see_shift_offer(offer_id, auth.uid()));

-- Claims on a direct offer follow the same visibility as the offer.
DROP POLICY IF EXISTS "Users can view shift claims at their locations" ON public.shift_offer_claims;
CREATE POLICY "Users can view shift claims at their locations"
  ON public.shift_offer_claims FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shift_offers so
      JOIN public.scheduled_shifts ss ON ss.id = so.shift_id
      JOIN public.schedules s ON s.id = ss.schedule_id
      WHERE so.id = shift_offer_claims.shift_offer_id
        AND public.has_location_access(auth.uid(), s.location_id)
    )
    AND public._can_see_shift_offer(shift_offer_claims.shift_offer_id, auth.uid())
  );

-- Direct offers are only created through offer_shift_direct (SECURITY DEFINER). Client inserts stay pool-only.
DROP POLICY IF EXISTS "Users can offer their own shifts" ON public.shift_offers;
CREATE POLICY "Users can offer their own shifts"
  ON public.shift_offers FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = offered_by_user_id
    AND coalesce(offer_target, 'pool') = 'pool'
    AND offered_to_user_id IS NULL
    AND EXISTS (
      SELECT 1 FROM scheduled_shifts
      WHERE scheduled_shifts.id = shift_offers.shift_id
      AND scheduled_shifts.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Admins/managers can offer shifts" ON public.shift_offers;
CREATE POLICY "Admins/managers can offer shifts"
  ON public.shift_offers FOR INSERT TO authenticated
  WITH CHECK (
    public._is_shift_manager_plus(auth.uid())
    AND coalesce(offer_target, 'pool') = 'pool'
    AND offered_to_user_id IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.scheduled_shifts ss
      JOIN public.schedules sc ON sc.id = ss.schedule_id
      WHERE ss.id = shift_offers.shift_id
        AND ss.user_id = shift_offers.offered_by_user_id
        AND public.has_location_access(auth.uid(), sc.location_id)
    )
  );

-- ---------- 5) Andy B: claim rules ----------
-- Team member claim = UPDATE shift_offers (available -> claimed) + INSERT shift_offer_claims.
-- Pool: claimer must have access to the offer's store (was: any signed-in user).
-- Direct: only the current recipient, while the direct offer is pending.
DROP POLICY IF EXISTS "Users can claim available offers" ON public.shift_offers;
CREATE POLICY "Users can claim available offers"
  ON public.shift_offers FOR UPDATE TO authenticated
  USING (
    status = 'available' AND claimed_by_user_id IS NULL
    AND public.has_location_access(auth.uid(), public._shift_offer_location(id))
    AND (
      coalesce(offer_target, 'pool') = 'pool'
      OR (offer_target = 'direct' AND offered_to_user_id = auth.uid() AND direct_state = 'pending')
    )
  )
  WITH CHECK (
    auth.uid() = claimed_by_user_id AND status = 'claimed'
    AND public.has_location_access(auth.uid(), public._shift_offer_location(id))
    AND (
      coalesce(offer_target, 'pool') = 'pool'
      OR (offer_target = 'direct' AND offered_to_user_id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "Users can create shift claims" ON public.shift_offer_claims;
CREATE POLICY "Users can create shift claims"
  ON public.shift_offer_claims FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.shift_offers o
      WHERE o.id = shift_offer_claims.shift_offer_id
        AND o.status IN ('available', 'claimed')
        AND public.has_location_access(auth.uid(), public._shift_offer_location(o.id))
        AND (
          coalesce(o.offer_target, 'pool') = 'pool'
          OR (o.offer_target = 'direct' AND o.offered_to_user_id = auth.uid() AND o.direct_state = 'pending')
        )
    )
  );

-- Column guard: nobody can flip a pool offer to direct, retarget a direct offer, or change direct state
-- through a plain table UPDATE. Only the direct-offer RPCs (which set croo.direct_shift_rpc = '1') may.
-- The recipient's own claim may move direct_state pending -> claimed (and nothing else direct).
CREATE OR REPLACE FUNCTION public.trg_shift_offer_direct_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE rpc_on boolean := coalesce(current_setting('croo.direct_shift_rpc', true), '') = '1';
BEGIN
  IF rpc_on THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF coalesce(NEW.offer_target, 'pool') <> 'pool' OR NEW.offered_to_user_id IS NOT NULL THEN
      RAISE EXCEPTION 'Direct offers must be sent with offer_shift_direct' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.offer_target IS DISTINCT FROM OLD.offer_target
     OR NEW.offered_to_user_id IS DISTINCT FROM OLD.offered_to_user_id
     OR NEW.direct_action_by_user_id IS DISTINCT FROM OLD.direct_action_by_user_id
     OR NEW.direct_action_role IS DISTINCT FROM OLD.direct_action_role
     OR NEW.direct_seq IS DISTINCT FROM OLD.direct_seq THEN
    RAISE EXCEPTION 'Direct offer details can only change through the direct offer actions' USING ERRCODE = '42501';
  END IF;
  IF NEW.direct_state IS DISTINCT FROM OLD.direct_state THEN
    IF NOT (OLD.offer_target = 'direct' AND OLD.direct_state = 'pending' AND NEW.direct_state = 'claimed'
            AND NEW.status = 'claimed' AND NEW.claimed_by_user_id = OLD.offered_to_user_id) THEN
      RAISE EXCEPTION 'Direct offer details can only change through the direct offer actions' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF OLD.offer_target = 'direct' AND NEW.status = 'claimed' AND OLD.status = 'available'
     AND NEW.claimed_by_user_id IS DISTINCT FROM OLD.offered_to_user_id THEN
    RAISE EXCEPTION 'Only the person this shift was offered to can claim it' USING ERRCODE = '42501';
  END IF;
  IF OLD.offer_target = 'direct' AND OLD.direct_state = 'declined' AND NEW.status = 'claimed' AND OLD.status = 'available' THEN
    RAISE EXCEPTION 'This direct offer was declined' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_shift_offer_direct_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shift_offer_direct_guard ON public.shift_offers;
CREATE TRIGGER shift_offer_direct_guard BEFORE INSERT OR UPDATE ON public.shift_offers
  FOR EACH ROW EXECUTE FUNCTION public.trg_shift_offer_direct_guard();

-- After the recipient claims a direct offer: mark direct_state claimed + history (claim itself is unchanged).
CREATE OR REPLACE FUNCTION public.trg_shift_offer_direct_claimed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.offer_target = 'direct' AND NEW.status = 'claimed' AND OLD.status = 'available' THEN
    PERFORM set_config('croo.direct_shift_rpc', '1', true);
    UPDATE shift_offers SET direct_state = 'claimed', direct_action_by_user_id = NEW.claimed_by_user_id,
      direct_action_role = 'recipient' WHERE id = NEW.id;
    PERFORM set_config('croo.direct_shift_rpc', '0', true);
    INSERT INTO shift_offer_direct_history (offer_id, to_user_id, action, actor_user_id, actor_is_manager)
    VALUES (NEW.id, OLD.offered_to_user_id, 'claimed', NEW.claimed_by_user_id, false);
  END IF;
  -- Manager gave a direct offer to someone other than the current recipient: tell the recipient.
  IF OLD.offer_target = 'direct' AND NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved'
     AND NEW.approved_via = 'assign' AND OLD.offered_to_user_id IS NOT NULL
     AND NEW.claimed_by_user_id IS DISTINCT FROM OLD.offered_to_user_id THEN
    INSERT INTO shift_offer_direct_history (offer_id, to_user_id, action, actor_user_id, actor_is_manager)
    VALUES (NEW.id, OLD.offered_to_user_id, 'assigned', NEW.approved_by_user_id, true);
    BEGIN
      PERFORM _shift_offer_push(NEW.id, 'direct_assigned_by_manager', OLD.offered_to_user_id,
        ':' || coalesce(extract(epoch FROM NEW.approved_at)::bigint::text, ''));
    EXCEPTION WHEN others THEN RAISE WARNING 'direct offer push failed: %', SQLERRM;
    END;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_shift_offer_direct_claimed() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shift_offer_direct_claimed ON public.shift_offers;
CREATE TRIGGER shift_offer_direct_claimed AFTER UPDATE ON public.shift_offers
  FOR EACH ROW EXECUTE FUNCTION public.trg_shift_offer_direct_claimed();

-- ---------- 6) Andy A: grants ----------
REVOKE ALL ON TABLE public.shift_offers FROM anon;
REVOKE TRUNCATE ON TABLE public.shift_offers FROM authenticated;
REVOKE ALL ON TABLE public.shift_offer_direct_history FROM anon;
REVOKE ALL ON TABLE public.shift_offer_direct_history FROM authenticated;
GRANT SELECT ON TABLE public.shift_offer_direct_history TO authenticated;
GRANT ALL ON TABLE public.shift_offer_direct_history TO service_role;

-- ---------- 7) Push ----------
-- Same function as drizzle 0142 (latest copy), plus the direct-offer kinds. Pool text is unchanged.
CREATE OR REPLACE FUNCTION public._shift_offer_push(_offer_id uuid, _kind text, _claimer uuid DEFAULT NULL, _dedup_suffix text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  o record; s record; loc uuid; pos text; when_txt text; owner_name text; claimer_name text; target_name text;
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
  -- For direct kinds _claimer carries the person the message is about (the recipient who passed / was passed over).
  SELECT coalesce(nullif(split_part(full_name, ' ', 1),''),'They') INTO target_name FROM profiles WHERE id = _claimer;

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
    SELECT array_agg(DISTINCT c.user_id) INTO ids FROM shift_offer_claims c
      WHERE c.shift_offer_id = _offer_id AND c.user_id IS DISTINCT FROM _claimer;
    ttl := 'Shift went to someone else';
    bod := 'Thanks for offering to pick up ' || when_txt || '. It went to a teammate this time.';
  ELSIF _kind = 'direct_offered' THEN
    ids := ARRAY[o.offered_to_user_id];
    ttl := 'Shift offered to you';
    bod := coalesce(owner_name,'A teammate') || '''s ' || coalesce(pos || ' ', '') || 'shift ' || when_txt || ' was offered to you. Tap to claim or deny.';
  ELSIF _kind = 'direct_declined' THEN
    -- Locked: offerer only, never managers.
    ids := ARRAY[o.offered_by_user_id];
    ttl := 'Shift offer declined';
    bod := coalesce(target_name,'They') || ' passed on your shift ' || when_txt || '. Pick someone else or send it to the pool.';
  ELSIF _kind = 'direct_declined_by_manager' THEN
    ids := ARRAY[o.offered_by_user_id, _claimer];
    ttl := 'Declined by manager';
    bod := 'A manager declined the direct offer of the shift ' || when_txt || '. Pick someone else or send it to the pool.';
  ELSIF _kind = 'direct_assigned_by_manager' THEN
    ids := ARRAY[_claimer];
    ttl := 'Reassigned by manager';
    bod := 'A manager gave the shift ' || when_txt || ' to someone else.';
  ELSIF _kind = 'direct_to_pool' THEN
    ids := ARRAY[_claimer];
    ttl := 'Shift offer moved to the pool';
    bod := 'The shift ' || when_txt || ' that was offered to you is now open to everyone at the store.';
  END IF;

  ids := array_remove(ids, NULL);
  IF ids IS NULL OR array_length(ids,1) IS NULL THEN RETURN; END IF;

  INSERT INTO alert_queue (alert_type, dedup_key, location_id, payload)
  VALUES ('shift_offer', 'shift_offer:' || _kind || ':' || _offer_id || ':' || coalesce(_claimer::text,'') || _dedup_suffix, loc,
    jsonb_build_object('user_ids', to_jsonb(ids), 'title', ttl, 'body', bod, 'notification_type', 'shift_approvals',
      'data', jsonb_build_object('type','shift_offer','kind',_kind,'offer_id',_offer_id,'shift_id',o.shift_id,'url','/messages')))
  ON CONFLICT (dedup_key) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public._shift_offer_push(uuid,text,uuid,text) FROM PUBLIC, anon, authenticated;

-- Insert push: pool offers unchanged; a direct offer pings only its recipient.
CREATE OR REPLACE FUNCTION public.trg_shift_offer_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE sfx text;
BEGIN
  IF TG_TABLE_NAME = 'shift_offers' THEN
    IF TG_OP = 'INSERT' AND NEW.status = 'available' THEN
      IF NEW.offer_target = 'direct' THEN
        PERFORM _shift_offer_push(NEW.id, 'direct_offered', NULL, ':0');
      ELSE
        PERFORM _shift_offer_push(NEW.id, 'offered');
      END IF;
    ELSIF TG_OP = 'UPDATE' AND NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
      -- Suffix with the approval time so a re-approval after Undo still sends.
      sfx := ':' || coalesce(extract(epoch FROM NEW.approved_at)::bigint::text, '');
      PERFORM _shift_offer_push(NEW.id, 'approved_owner', NEW.claimed_by_user_id, sfx);
      PERFORM _shift_offer_push(NEW.id, 'approved_claimer', NEW.claimed_by_user_id, sfx);
      PERFORM _shift_offer_push(NEW.id, 'lost_claimer', NEW.claimed_by_user_id, sfx);
    END IF;
  ELSIF TG_TABLE_NAME = 'shift_offer_claims' AND TG_OP = 'INSERT' THEN
    IF coalesce(current_setting('croo.shift_offer_assign', true), '') <> '1' THEN
      PERFORM _shift_offer_push(NEW.shift_offer_id, 'claimed', NEW.user_id);
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN
  RAISE WARNING 'shift offer push failed: %', SQLERRM;  -- never block the offer itself
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.trg_shift_offer_push() FROM PUBLIC, anon, authenticated;

-- ---------- 8) RPCs ----------
-- Shared checks for a direct offer action. Locks the offer + shift.
CREATE OR REPLACE FUNCTION public._direct_offer_lock(_offer_id uuid, OUT o public.shift_offers, OUT owner_id uuid, OUT loc uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM shift_offers WHERE id = _offer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Offer not found' USING ERRCODE = 'P0002'; END IF;
  SELECT ss.id, ss.user_id, sc.location_id INTO s
    FROM scheduled_shifts ss JOIN schedules sc ON sc.id = ss.schedule_id
    WHERE ss.id = o.shift_id FOR UPDATE OF ss;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shift no longer exists' USING ERRCODE = 'P0002'; END IF;
  owner_id := s.user_id; loc := s.location_id;
  IF o.offer_target <> 'direct' THEN RAISE EXCEPTION 'This is not a direct offer'; END IF;
  IF o.status <> 'available' THEN RAISE EXCEPTION 'This shift is no longer open'; END IF;
  IF public._shift_has_started(s.id) THEN RAISE EXCEPTION 'This shift has already started'; END IF;
END $$;
REVOKE ALL ON FUNCTION public._direct_offer_lock(uuid) FROM PUBLIC, anon, authenticated;

-- Target must be active crew at the store, not the shift owner.
CREATE OR REPLACE FUNCTION public._direct_offer_check_target(_to uuid, _owner uuid, _loc uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF _to IS NULL THEN RAISE EXCEPTION 'Pick a person'; END IF;
  IF _to = _owner THEN RAISE EXCEPTION 'You cannot offer a shift to its owner'; END IF;
  IF NOT EXISTS (SELECT 1 FROM user_locations ul WHERE ul.user_id = _to AND ul.location_id = _loc) THEN
    RAISE EXCEPTION 'That person is not at this store';
  END IF;
  IF EXISTS (SELECT 1 FROM profiles p WHERE p.id = _to AND p.is_active = false) THEN
    RAISE EXCEPTION 'That person is not active';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._direct_offer_check_target(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Offer a shift directly to one person. Shift owner, or manager+ at the store. Returns the new offer id.
CREATE OR REPLACE FUNCTION public.offer_shift_direct(_shift_id uuid, _to_user_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s record; new_id uuid; is_mgr boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501'; END IF;
  SELECT ss.id, ss.user_id, sc.location_id INTO s
    FROM scheduled_shifts ss JOIN schedules sc ON sc.id = ss.schedule_id
    WHERE ss.id = _shift_id FOR UPDATE OF ss;
  IF NOT FOUND THEN RAISE EXCEPTION 'Shift no longer exists' USING ERRCODE = 'P0002'; END IF;
  IF s.user_id IS NULL THEN RAISE EXCEPTION 'This shift has no owner'; END IF;
  is_mgr := public._is_shift_manager_plus(auth.uid()) AND public.has_location_access(auth.uid(), s.location_id);
  IF NOT (s.user_id = auth.uid() OR is_mgr) THEN
    RAISE EXCEPTION 'Only the shift owner or a manager at this store can offer it' USING ERRCODE = '42501';
  END IF;
  IF public._shift_has_started(s.id) THEN RAISE EXCEPTION 'This shift has already started'; END IF;
  IF EXISTS (SELECT 1 FROM shift_offers WHERE shift_id = _shift_id AND status IN ('available','claimed')) THEN
    RAISE EXCEPTION 'This shift is already in the marketplace';
  END IF;
  PERFORM public._direct_offer_check_target(_to_user_id, s.user_id, s.location_id);

  PERFORM set_config('croo.direct_shift_rpc', '1', true);
  INSERT INTO shift_offers (shift_id, offered_by_user_id, status, offer_target, offered_to_user_id, direct_state, direct_seq)
  VALUES (_shift_id, s.user_id, 'available', 'direct', _to_user_id, 'pending', 0)
  RETURNING id INTO new_id;
  PERFORM set_config('croo.direct_shift_rpc', '0', true);
  INSERT INTO shift_offer_direct_history (offer_id, to_user_id, action, actor_user_id, actor_is_manager)
  VALUES (new_id, _to_user_id, 'offered', auth.uid(), s.user_id <> auth.uid());
  RETURN new_id;
END $$;
REVOKE ALL ON FUNCTION public.offer_shift_direct(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.offer_shift_direct(uuid, uuid) TO authenticated;

-- Recipient denies. Pings the offerer only.
CREATE OR REPLACE FUNCTION public.decline_direct_shift_offer(_offer_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE g record; o public.shift_offers;
BEGIN
  SELECT * INTO g FROM public._direct_offer_lock(_offer_id);
  o := g.o;
  IF o.offered_to_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Only the person this shift was offered to can deny it' USING ERRCODE = '42501';
  END IF;
  IF o.direct_state = 'declined' THEN RETURN; END IF;
  IF o.direct_state <> 'pending' THEN RAISE EXCEPTION 'This offer is no longer waiting on you'; END IF;

  PERFORM set_config('croo.direct_shift_rpc', '1', true);
  UPDATE shift_offers SET direct_state = 'declined', direct_action_by_user_id = auth.uid(),
    direct_action_role = 'recipient', updated_at = now() WHERE id = _offer_id;
  PERFORM set_config('croo.direct_shift_rpc', '0', true);
  INSERT INTO shift_offer_direct_history (offer_id, to_user_id, action, actor_user_id, actor_is_manager)
  VALUES (_offer_id, o.offered_to_user_id, 'declined', auth.uid(), false);
  BEGIN
    PERFORM _shift_offer_push(_offer_id, 'direct_declined', o.offered_to_user_id, ':' || o.direct_seq::text);
  EXCEPTION WHEN others THEN RAISE WARNING 'direct offer push failed: %', SQLERRM;
  END;
END $$;
REVOKE ALL ON FUNCTION public.decline_direct_shift_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decline_direct_shift_offer(uuid) TO authenticated;

-- Manager+ denies for the recipient. Labeled "Declined by manager". Pings offerer + recipient.
CREATE OR REPLACE FUNCTION public.manager_decline_direct_shift_offer(_offer_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE g record; o public.shift_offers;
BEGIN
  SELECT * INTO g FROM public._direct_offer_lock(_offer_id);
  o := g.o;
  IF NOT (public._is_shift_manager_plus(auth.uid()) AND public.has_location_access(auth.uid(), g.loc)) THEN
    RAISE EXCEPTION 'Only a manager at this store can do that' USING ERRCODE = '42501';
  END IF;
  IF o.direct_state = 'declined' THEN RETURN; END IF;
  IF o.direct_state <> 'pending' THEN RAISE EXCEPTION 'This offer is no longer pending'; END IF;

  PERFORM set_config('croo.direct_shift_rpc', '1', true);
  UPDATE shift_offers SET direct_state = 'declined', direct_action_by_user_id = auth.uid(),
    direct_action_role = 'manager', updated_at = now() WHERE id = _offer_id;
  PERFORM set_config('croo.direct_shift_rpc', '0', true);
  INSERT INTO shift_offer_direct_history (offer_id, to_user_id, action, actor_user_id, actor_is_manager)
  VALUES (_offer_id, o.offered_to_user_id, 'declined', auth.uid(), true);
  BEGIN
    PERFORM _shift_offer_push(_offer_id, 'direct_declined_by_manager', o.offered_to_user_id, ':' || o.direct_seq::text);
  EXCEPTION WHEN others THEN RAISE WARNING 'direct offer push failed: %', SQLERRM;
  END;
END $$;
REVOKE ALL ON FUNCTION public.manager_decline_direct_shift_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manager_decline_direct_shift_offer(uuid) TO authenticated;

-- Pick someone else: SAME offer row, new recipient, back to pending. No new row.
CREATE OR REPLACE FUNCTION public.redirect_direct_shift_offer(_offer_id uuid, _to_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE g record; o public.shift_offers; is_mgr boolean; by_mgr boolean;
BEGIN
  SELECT * INTO g FROM public._direct_offer_lock(_offer_id);
  o := g.o;
  is_mgr := public._is_shift_manager_plus(auth.uid()) AND public.has_location_access(auth.uid(), g.loc);
  IF NOT (o.offered_by_user_id = auth.uid() OR is_mgr) THEN
    RAISE EXCEPTION 'Only the person who offered this shift or a manager at this store can redirect it' USING ERRCODE = '42501';
  END IF;
  IF _to_user_id = o.offered_to_user_id AND o.direct_state = 'pending' THEN RETURN; END IF;
  PERFORM public._direct_offer_check_target(_to_user_id, o.offered_by_user_id, g.loc);
  by_mgr := o.offered_by_user_id <> auth.uid();

  PERFORM set_config('croo.direct_shift_rpc', '1', true);
  UPDATE shift_offers SET offered_to_user_id = _to_user_id, direct_state = 'pending',
    direct_action_by_user_id = auth.uid(), direct_action_role = CASE WHEN by_mgr THEN 'manager' ELSE 'recipient' END,
    direct_seq = o.direct_seq + 1, updated_at = now()
  WHERE id = _offer_id;
  PERFORM set_config('croo.direct_shift_rpc', '0', true);
  INSERT INTO shift_offer_direct_history (offer_id, to_user_id, action, actor_user_id, actor_is_manager)
  VALUES (_offer_id, _to_user_id, 'redirected', auth.uid(), by_mgr);
  BEGIN
    PERFORM _shift_offer_push(_offer_id, 'direct_offered', NULL, ':' || (o.direct_seq + 1)::text);
  EXCEPTION WHEN others THEN RAISE WARNING 'direct offer push failed: %', SQLERRM;
  END;
END $$;
REVOKE ALL ON FUNCTION public.redirect_direct_shift_offer(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redirect_direct_shift_offer(uuid, uuid) TO authenticated;

-- Send to pool: SAME row becomes a normal pool offer; the store gets the usual "Shift up for grabs".
CREATE OR REPLACE FUNCTION public.send_direct_shift_offer_to_pool(_offer_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE g record; o public.shift_offers; is_mgr boolean; by_mgr boolean; prev uuid;
BEGIN
  SELECT * INTO g FROM public._direct_offer_lock(_offer_id);
  o := g.o;
  is_mgr := public._is_shift_manager_plus(auth.uid()) AND public.has_location_access(auth.uid(), g.loc);
  IF NOT (o.offered_by_user_id = auth.uid() OR is_mgr) THEN
    RAISE EXCEPTION 'Only the person who offered this shift or a manager at this store can send it to the pool' USING ERRCODE = '42501';
  END IF;
  by_mgr := o.offered_by_user_id <> auth.uid();
  prev := o.offered_to_user_id;

  PERFORM set_config('croo.direct_shift_rpc', '1', true);
  UPDATE shift_offers SET offer_target = 'pool', offered_to_user_id = NULL, direct_state = NULL,
    direct_action_by_user_id = auth.uid(), direct_action_role = CASE WHEN by_mgr THEN 'manager' ELSE NULL END,
    updated_at = now()
  WHERE id = _offer_id;
  PERFORM set_config('croo.direct_shift_rpc', '0', true);
  INSERT INTO shift_offer_direct_history (offer_id, to_user_id, action, actor_user_id, actor_is_manager)
  VALUES (_offer_id, prev, 'to_pool', auth.uid(), by_mgr);
  BEGIN
    IF prev IS NOT NULL AND prev <> auth.uid() THEN
      PERFORM _shift_offer_push(_offer_id, 'direct_to_pool', prev, ':' || o.direct_seq::text);
    END IF;
    PERFORM _shift_offer_push(_offer_id, 'offered', NULL, ':pool' || o.direct_seq::text);
  EXCEPTION WHEN others THEN RAISE WARNING 'direct offer push failed: %', SQLERRM;
  END;
END $$;
REVOKE ALL ON FUNCTION public.send_direct_shift_offer_to_pool(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_direct_shift_offer_to_pool(uuid) TO authenticated;
