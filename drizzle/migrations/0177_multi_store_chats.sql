-- Multi-store chats (Jordan, Dec 31 2026). A chat may cover several stores of one organization.
-- chats.location_ids is NULL for a one-store chat (location_id is the store), so existing rows are unchanged.
-- A member sees the chat while they have access to at least one of its stores.

ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS location_ids uuid[];

CREATE OR REPLACE FUNCTION public.has_chat_store_access(_user_id uuid, _location_id uuid, _location_ids uuid[])
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT public.has_location_access(_user_id, _location_id)
    OR EXISTS (SELECT 1 FROM unnest(coalesce(_location_ids, '{}'::uuid[])) AS l(id)
               WHERE public.has_location_access(_user_id, l.id));
$$;

-- A signed-in user may only put stores on a chat that they can access, all in the chat's organization.
CREATE OR REPLACE FUNCTION public.enforce_chat_stores()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE _org uuid;
BEGIN
  IF NEW.location_ids IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.location_ids IS NOT DISTINCT FROM OLD.location_ids
     AND NEW.location_id IS NOT DISTINCT FROM OLD.location_id THEN RETURN NEW; END IF;
  SELECT organization_id INTO _org FROM public.locations WHERE id = NEW.location_id;
  IF _org IS NULL OR NOT NEW.location_id = ANY (NEW.location_ids) OR EXISTS (
    SELECT 1 FROM unnest(NEW.location_ids) AS l(id)
    LEFT JOIN public.locations loc ON loc.id = l.id
    WHERE loc.organization_id IS DISTINCT FROM _org
       OR (auth.uid() IS NOT NULL AND NOT public.has_location_access(auth.uid(), l.id))
  ) THEN
    RAISE EXCEPTION 'chat stores not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_chats_store_guard ON public.chats;
CREATE TRIGGER trg_chats_store_guard BEFORE INSERT OR UPDATE OF location_id, location_ids ON public.chats
  FOR EACH ROW EXECUTE FUNCTION public.enforce_chat_stores();

DROP POLICY IF EXISTS "Users can view chats at their locations" ON public.chats;
CREATE POLICY "Users can view chats at their locations" ON public.chats FOR SELECT TO authenticated
  USING (public.has_chat_store_access(auth.uid(), location_id, location_ids)
         AND (public.is_chat_member(auth.uid(), id) OR created_by = auth.uid()));

CREATE OR REPLACE FUNCTION public.enforce_chat_member_location_access()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $function$
DECLARE _loc uuid; _locs uuid[];
BEGIN
  SELECT c.location_id, c.location_ids INTO _loc, _locs FROM public.chats c WHERE c.id = NEW.chat_id;
  IF _loc IS NOT NULL AND NOT public.has_chat_store_access(NEW.user_id, _loc, _locs) THEN
    RAISE EXCEPTION 'user % has no access to location % (chat %)', NEW.user_id, _loc, NEW.chat_id
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;

-- Removing someone from a store: one-store chats behave as before; a multi-store chat is left only
-- when they are no longer assigned to any of its stores.
CREATE OR REPLACE FUNCTION public.remove_location_chat_members_on_unassign()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  DELETE FROM public.chat_members
  WHERE user_id = OLD.user_id
    AND chat_id IN (
      SELECT c.id FROM public.chats c
      WHERE (c.location_ids IS NULL AND c.location_id = OLD.location_id)
         OR (OLD.location_id = ANY (c.location_ids) AND NOT EXISTS (
               SELECT 1 FROM public.user_locations ul
               WHERE ul.user_id = OLD.user_id AND ul.location_id = ANY (c.location_ids)))
    );
  RETURN OLD;
END;
$function$;

-- Unread counts: same function, with a multi-store chat counted under each of its stores.
DO $$
DECLARE _def text; _new text;
BEGIN
  SELECT pg_get_functiondef('public.get_chat_unread_counts(uuid,uuid)'::regprocedure) INTO _def;
  IF position('c.location_ids' IN _def) > 0 THEN RETURN; END IF;
  _new := replace(_def, 'cm.user_id = _user_id AND c.location_id = _location_id',
    'cm.user_id = _user_id AND (c.location_id = _location_id OR _location_id = ANY (c.location_ids))');
  IF _new = _def THEN RAISE EXCEPTION 'get_chat_unread_counts changed; update this migration'; END IF;
  EXECUTE _new;
END $$;
