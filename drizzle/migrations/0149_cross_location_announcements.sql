-- 0149_cross_location_announcements
-- Team Feed posts / announcements sent to several stores at once (Jordan, Dec 13 2026).
--
-- One post row (announcement_posts.location_id = the store it was written from, exactly as today) plus
-- one row per receiving store in announcement_post_locations. Single-store posts write NO target rows
-- and keep every existing policy / path unchanged.
--
-- Security (Andy, Dec 13 2026):
--   1. Posting scope is enforced in the DB. Every target row must pass _announcement_target_allowed:
--      has_location_access(poster, store) for EVERY store (incl. the post's own store), and more than one
--      store needs admin tier (has_role_or_higher admin) or org admin of that org. Managers: own store only.
--      create_announcement_post (SECURITY INVOKER) inserts the post + all targets in one statement block,
--      so one bad store raises and the WHOLE post rolls back.
--   2. Org boundary: every target store must belong to the same organization as the post's own store
--      (never cross-org, even for has_role(admin) / super admin).
--   3. Reads: the new SELECT policy shows a post via targets only when at least one target store passes
--      has_location_access for the viewer (+ the channel's managers-only audience). Feed dedupe is display only.
--   Comments / chat policies are NOT changed (they still follow "post readable").
--
-- Undo: SHARED_WORKSPACE/undo/0149_cross_location_announcements.down.sql

CREATE TABLE IF NOT EXISTS public.announcement_post_locations (
  post_id uuid NOT NULL REFERENCES public.announcement_posts(id) ON DELETE CASCADE,
  location_id uuid NOT NULL REFERENCES public.locations(id) ON DELETE CASCADE,
  audience_type text NOT NULL DEFAULT 'everyone' CHECK (audience_type IN ('everyone', 'managers')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, location_id)
);
CREATE INDEX IF NOT EXISTS announcement_post_locations_location_idx
  ON public.announcement_post_locations (location_id, created_at DESC);

ALTER TABLE public.announcement_post_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.announcement_post_locations FROM PUBLIC, anon;
REVOKE UPDATE, DELETE, TRUNCATE ON public.announcement_post_locations FROM authenticated;
GRANT SELECT, INSERT ON public.announcement_post_locations TO authenticated;
GRANT ALL ON public.announcement_post_locations TO service_role;

-- The audience a post's targets must carry: managers-only channel -> 'managers', else 'everyone'.
CREATE OR REPLACE FUNCTION public._announcement_post_audience(_channel_id uuid)
RETURNS text
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN _channel_id IS NULL THEN 'everyone'
    WHEN (SELECT c.audience_type FROM public.announcement_channels c WHERE c.id = _channel_id) = 'everyone' THEN 'everyone'
    ELSE 'managers'
  END
$$;

-- THE posting-scope rule (one place): may _user send a post written at _home_location to _target_location?
CREATE OR REPLACE FUNCTION public._announcement_target_allowed(_user uuid, _home_location uuid, _target_location uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT _user IS NOT NULL AND _home_location IS NOT NULL AND _target_location IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.locations home
      JOIN public.locations tgt ON tgt.id = _target_location
      WHERE home.id = _home_location
        AND home.organization_id IS NOT NULL
        AND tgt.organization_id = home.organization_id           -- (2) same org, never cross-org
        AND tgt.is_active IS NOT FALSE
        AND public.has_location_access(_user, home.id)            -- poster really belongs to the home store
        AND public.has_location_access(_user, tgt.id)             -- (1) every chosen store is in scope
        AND (
          tgt.id = home.id                                         -- own store: anyone who may post there
          OR public.has_role_or_higher(_user, 'admin')             -- district / store admin tier, still scoped above
          OR public.is_org_admin(_user, home.organization_id)      -- org admin of THIS org
        )
    )
$$;

-- Insert check for one target row: the caller wrote the (live) post, the audience matches the post's
-- channel, and the scope rule passes.
CREATE OR REPLACE FUNCTION public._announcement_target_row_ok(_post_id uuid, _location_id uuid, _audience text)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.announcement_posts p
    WHERE p.id = _post_id
      AND p.author_id = auth.uid()
      AND p.deleted_at IS NULL
      AND p.location_id IS NOT NULL
      AND _audience = public._announcement_post_audience(p.channel_id)
      AND public._announcement_target_allowed(auth.uid(), p.location_id, _location_id)
  )
$$;

-- (3) Read rule via targets: at least one target store passes has_location_access for the viewer
-- (and managers-only targets need shift manager or above, same tier as the channel rule).
CREATE OR REPLACE FUNCTION public._announcement_post_visible_via_targets(_user uuid, _post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT _user IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.announcement_post_locations t
    JOIN public.announcement_posts p ON p.id = t.post_id AND p.deleted_at IS NULL
    WHERE t.post_id = _post_id
      AND public.has_location_access(_user, t.location_id)
      AND (t.audience_type = 'everyone' OR public.has_role_or_higher(_user, 'shift_manager'))
  )
$$;

CREATE OR REPLACE FUNCTION public._is_announcement_post_author(_user uuid, _post_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (SELECT 1 FROM public.announcement_posts p WHERE p.id = _post_id AND p.author_id = _user)
$$;

REVOKE ALL ON FUNCTION public._announcement_post_audience(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._announcement_target_allowed(uuid, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._announcement_target_row_ok(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._announcement_post_visible_via_targets(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public._is_announcement_post_author(uuid, uuid) FROM PUBLIC, anon;
-- Policies run as the caller, so authenticated needs EXECUTE; each helper only answers yes/no.
GRANT EXECUTE ON FUNCTION public._announcement_post_audience(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._announcement_target_allowed(uuid, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._announcement_target_row_ok(uuid, uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._announcement_post_visible_via_targets(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public._is_announcement_post_author(uuid, uuid) TO authenticated, service_role;

-- Target rows: insert only through the scope rule; read your own stores' rows or your own post's rows.
DROP POLICY IF EXISTS "Post targets insert within poster scope" ON public.announcement_post_locations;
CREATE POLICY "Post targets insert within poster scope" ON public.announcement_post_locations
  FOR INSERT TO authenticated
  WITH CHECK (public._announcement_target_row_ok(post_id, location_id, audience_type));

DROP POLICY IF EXISTS "Post targets readable by store members or author" ON public.announcement_post_locations;
CREATE POLICY "Post targets readable by store members or author" ON public.announcement_post_locations
  FOR SELECT TO authenticated
  USING (public.has_location_access(auth.uid(), location_id) OR public._is_announcement_post_author(auth.uid(), post_id));

-- Posts: additive SELECT policy (the existing "Posts readable by audience members" is unchanged).
DROP POLICY IF EXISTS "Posts readable at target stores" ON public.announcement_posts;
CREATE POLICY "Posts readable at target stores" ON public.announcement_posts
  FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND public._announcement_post_visible_via_targets(auth.uid(), id));

-- Seen marks: receivers at a target store can mark seen + see the seen-by list (same read rule).
DROP POLICY IF EXISTS "Target store members view post reads" ON public.announcement_reads;
CREATE POLICY "Target store members view post reads" ON public.announcement_reads
  FOR SELECT TO authenticated
  USING (post_id IS NOT NULL AND public._announcement_post_visible_via_targets(auth.uid(), post_id));

DROP POLICY IF EXISTS "Target store members mark posts read" ON public.announcement_reads;
CREATE POLICY "Target store members mark posts read" ON public.announcement_reads
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id AND post_id IS NOT NULL AND public._announcement_post_visible_via_targets(auth.uid(), post_id));

-- One save path for multi-store posts. SECURITY INVOKER: the post insert goes through the existing
-- "Location members create feed posts" policy and every target through the scope policy above; any
-- failure raises, so nothing is saved (whole post rejected).
CREATE OR REPLACE FUNCTION public.create_announcement_post(
  _location_id uuid,
  _location_ids uuid[],
  _channel_id uuid DEFAULT NULL,
  _badge_id uuid DEFAULT NULL,
  _is_announcement boolean DEFAULT false,
  _require_confirm boolean DEFAULT false,
  _subject text DEFAULT NULL,
  _body text DEFAULT '',
  _media jsonb DEFAULT '[]'::jsonb,
  _pinned boolean DEFAULT false
)
RETURNS public.announcement_posts
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  _uid uuid := auth.uid();
  _targets uuid[];
  _bad uuid;
  _audience text;
  _brand uuid;
  _post public.announcement_posts;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'Not signed in' USING ERRCODE = '42501';
  END IF;
  IF _location_id IS NULL THEN
    RAISE EXCEPTION 'Missing store' USING ERRCODE = '22023';
  END IF;
  SELECT array_agg(DISTINCT x) INTO _targets
  FROM unnest(coalesce(_location_ids, '{}'::uuid[]) || _location_id) AS x
  WHERE x IS NOT NULL;
  IF array_length(_targets, 1) > 100 THEN
    RAISE EXCEPTION 'Too many stores' USING ERRCODE = '22023';
  END IF;

  SELECT x INTO _bad FROM unnest(_targets) AS x
  WHERE NOT public._announcement_target_allowed(_uid, _location_id, x)
  LIMIT 1;
  IF _bad IS NOT NULL THEN
    RAISE EXCEPTION 'Not allowed to post to store %', _bad USING ERRCODE = '42501';
  END IF;

  _audience := public._announcement_post_audience(_channel_id);
  SELECT l.brand_id INTO _brand FROM public.locations l WHERE l.id = _location_id;

  INSERT INTO public.announcement_posts (
    author_id, location_id, brand_id, channel_id, badge_id, is_announcement, require_confirm,
    subject, body, media, pinned
  ) VALUES (
    _uid, _location_id, _brand, _channel_id, _badge_id, coalesce(_is_announcement, false),
    coalesce(_is_announcement, false) AND coalesce(_require_confirm, false),
    CASE WHEN coalesce(_is_announcement, false) THEN nullif(btrim(coalesce(_subject, '')), '') ELSE NULL END,
    coalesce(_body, ''), coalesce(_media, '[]'::jsonb), coalesce(_pinned, false)
  ) RETURNING * INTO _post;

  IF array_length(_targets, 1) > 1 THEN
    INSERT INTO public.announcement_post_locations (post_id, location_id, audience_type)
    SELECT _post.id, x, _audience FROM unnest(_targets) AS x;
  END IF;

  RETURN _post;
END;
$$;
REVOKE ALL ON FUNCTION public.create_announcement_post(uuid, uuid[], uuid, uuid, boolean, boolean, text, text, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_announcement_post(uuid, uuid[], uuid, uuid, boolean, boolean, text, text, jsonb, boolean) TO authenticated, service_role;

-- Who to notify for a post: everyone in its home-store channel audience + everyone at each target
-- store in the target audience, ONCE per person (dedupe by post, not by store). Author only.
CREATE OR REPLACE FUNCTION public.announcement_post_recipients(_post_id uuid)
RETURNS TABLE(user_id uuid)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  _p public.announcement_posts;
BEGIN
  SELECT * INTO _p FROM public.announcement_posts WHERE id = _post_id AND deleted_at IS NULL;
  IF _p.id IS NULL OR _p.author_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT DISTINCT r.uid FROM (
    SELECT f.user_id AS uid FROM public.feed_channel_audience_recipients(_p.location_id, _p.channel_id) f
    UNION
    SELECT ul.user_id
    FROM public.announcement_post_locations t
    JOIN public.user_locations ul ON ul.location_id = t.location_id
    WHERE t.post_id = _p.id
      AND (t.audience_type = 'everyone' OR public.has_role_or_higher(ul.user_id, 'shift_manager'))
  ) r
  WHERE r.uid IS NOT NULL AND r.uid <> _p.author_id;
END;
$$;
REVOKE ALL ON FUNCTION public.announcement_post_recipients(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.announcement_post_recipients(uuid) TO authenticated, service_role;

-- Live feed: target rows reach open feeds at receiving stores (guarded, idempotent).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'announcement_post_locations'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.announcement_post_locations;
  END IF;
END $$;
