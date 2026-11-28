CREATE OR REPLACE FUNCTION public.soft_delete_announcement_comment(_comment_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_author uuid;
BEGIN
  SELECT author_id INTO v_author
  FROM public.announcement_comments
  WHERE id = _comment_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Comment not found';
  END IF;
  IF v_author <> auth.uid() AND NOT public.has_role_or_higher(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not allowed to delete this comment';
  END IF;
  UPDATE public.announcement_comments SET deleted_at = now()
  WHERE id = _comment_id AND deleted_at IS NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.soft_delete_announcement_comment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_announcement_comment(uuid) TO authenticated;