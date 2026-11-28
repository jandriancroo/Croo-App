CREATE OR REPLACE FUNCTION public.admin_unsend_message(_message_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_message public.messages%ROWTYPE;
  v_chat public.chats%ROWTYPE;
BEGIN
  IF v_user IS NULL OR NOT public.has_role_or_higher(v_user, 'admin') THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_message FROM public.messages WHERE id = _message_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_chat FROM public.chats WHERE id = v_message.chat_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_chat_member(v_user, v_chat.id)
     OR v_chat.is_announcement IS TRUE
     OR v_message.sender_id = v_user
     OR v_message.is_deleted_for_everyone IS TRUE
     OR v_message.deleted_at IS NOT NULL
     OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = v_message.sender_id AND ur.role IN ('admin','org_admin','super_admin'))
     OR (v_chat.location_id IS NOT NULL AND NOT (
       public.has_location_access(v_user, v_chat.location_id)
       OR EXISTS (SELECT 1 FROM public.locations l WHERE l.id = v_chat.location_id AND public.is_org_admin(v_user, l.organization_id))
     )) THEN
    RAISE EXCEPTION 'Not allowed' USING ERRCODE = '42501';
  END IF;
  UPDATE public.messages SET is_deleted_for_everyone = true, deleted_by = v_user,
    deleted_at = now(), content = NULL, attachment_url = NULL, attachment_type = NULL
  WHERE id = _message_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_unsend_message(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_unsend_message(uuid) TO authenticated;