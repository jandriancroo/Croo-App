CREATE OR REPLACE FUNCTION public._can_moderate_announcement_comment(_comment_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_allowed boolean;
BEGIN
  SELECT public.has_role_or_higher(v_user, 'admin') AND (
    (p.location_id IS NOT NULL AND public.has_location_access(v_user, p.location_id))
    OR (p.location_id IS NULL AND (
      public.has_role(v_user, 'super_admin')
      OR EXISTS (
        SELECT 1 FROM public.organizations o
        WHERE o.brand_id = p.brand_id AND public.is_org_admin(v_user, o.id)
      )
    ))
  ) INTO v_allowed
  FROM public.announcement_comments c
  JOIN public.announcement_posts p ON p.id = c.post_id
  WHERE c.id = _comment_id;
  RETURN coalesce(v_allowed, false);
END;
$$;
REVOKE EXECUTE ON FUNCTION public._can_moderate_announcement_comment(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.soft_delete_announcement_comment(_comment_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_author uuid;
BEGIN
  SELECT author_id INTO v_author FROM public.announcement_comments
  WHERE id = _comment_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Comment not found' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL OR NOT (v_author = auth.uid() OR public._can_moderate_announcement_comment(_comment_id)) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.announcement_comments SET deleted_at = now()
  WHERE id = _comment_id AND deleted_at IS NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.soft_delete_announcement_comment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_announcement_comment(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.edit_announcement_comment(_comment_id uuid, _body text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_author uuid;
BEGIN
  SELECT author_id INTO v_author FROM public.announcement_comments
  WHERE id = _comment_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Comment not found' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL OR NOT (v_author = auth.uid() OR public._can_moderate_announcement_comment(_comment_id)) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  _body := btrim(_body);
  IF _body IS NULL OR char_length(_body) = 0 OR char_length(_body) > 4000 THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.announcement_comments SET body = _body, edited_at = now()
  WHERE id = _comment_id AND deleted_at IS NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.edit_announcement_comment(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.edit_announcement_comment(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.restore_announcement_comment(_comment_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM 1 FROM public.announcement_comments
  WHERE id = _comment_id AND deleted_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Comment not found' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL OR NOT public._can_moderate_announcement_comment(_comment_id) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.announcement_comments SET deleted_at = NULL
  WHERE id = _comment_id AND deleted_at IS NOT NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.restore_announcement_comment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.restore_announcement_comment(uuid) TO authenticated;