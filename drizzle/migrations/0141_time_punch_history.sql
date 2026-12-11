-- Punch history (append-only audit trail for time_punches). Approved by Jordan 2026-12-10 on the call.
-- Written by Ryan (Grok Bot). Design: PLAN_v6_REMAINING.md section 3, with Jordan's two calls:
--   (1) kiosk taps ARE logged, as their own tagged rows (action 'insert', actor_source 'kiosk');
--   (2) history rows SURVIVE permanent deletes (no foreign keys anywhere on this table).
--
-- What this adds:
--   * public.time_punch_history          new table, plain copied columns, NO foreign keys
--   * public.trg_time_punch_history()    SECURITY DEFINER row trigger function (the only writer)
--   * trg_zz_time_punch_history_ins/upd/del  AFTER row triggers on time_punches ("zz" = fire last)
--   * append-only guard: UPDATE/DELETE/TRUNCATE on history refused; TRUNCATE on time_punches refused
--   * public.delete_time_punches_as(actor, location_ids, punch_ids)  service-role-only delete that
--     stamps WHICH manager asked (used by the delete-time-punches edge function)
--   * RLS: managers-and-above read history for stores they have access to; nobody writes directly.
--
-- What it does NOT change: no existing column, policy, function or trigger on time_punches is
-- altered. Every existing trigger still fires as before. Pay math does not read this table.
--
-- Punch clock safety: kiosk inserts run one tiny INSERT into history. The kiosk branch is wrapped
-- so a history failure only raises a WARNING and the tap still saves (a tap is never refused
-- because of history). Manager edits/deletes fail closed: if history cannot be written the edit
-- rolls back, so there is never an unrecorded manager edit.
--
-- Undo (fast, safe; history rows are lost with the table, punches are untouched):
--   DROP TRIGGER IF EXISTS trg_zz_time_punch_history_ins ON public.time_punches;
--   DROP TRIGGER IF EXISTS trg_zz_time_punch_history_upd ON public.time_punches;
--   DROP TRIGGER IF EXISTS trg_zz_time_punch_history_del ON public.time_punches;
--   DROP TRIGGER IF EXISTS trg_time_punches_no_truncate ON public.time_punches;
--   DROP FUNCTION IF EXISTS public.delete_time_punches_as(uuid, uuid[], uuid[]);   -- revert the edge function first
--   DROP FUNCTION IF EXISTS public.trg_time_punch_history();
--   DROP TABLE IF EXISTS public.time_punch_history;           -- drops its guard triggers + policy too
--   DROP FUNCTION IF EXISTS public.time_punch_history_guard();
--   (Undo-lite that keeps the history: just drop the three trg_zz_time_punch_history_* triggers.)

CREATE TABLE IF NOT EXISTS public.time_punch_history (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_at       timestamptz NOT NULL DEFAULT now(),
  action         text NOT NULL CHECK (action IN ('insert','update','delete','schedule_change')),
  actor_id       uuid,                               -- plain copy, NO foreign key
  actor_source   text NOT NULL CHECK (actor_source IN ('kiosk','browser','delete_function','system')),
  txid           bigint NOT NULL DEFAULT txid_current(),
  punch_id       uuid NOT NULL,                      -- plain copy, NO foreign key
  user_id        uuid NOT NULL,                      -- plain copy, NO foreign key
  location_id    uuid,                               -- plain copy, NO foreign key (RLS key)
  -- the row before the change (NULL on insert)
  old_punch_type text, old_punch_time timestamptz, old_shift_id uuid, old_notes text,
  old_break_type text, old_is_auto_punched_out boolean,
  old_created_by uuid, old_created_at timestamptz, old_edited_by uuid, old_edited_at timestamptz,
  -- the row after the change (NULL on delete)
  new_user_id uuid, new_location_id uuid,
  new_punch_type text, new_punch_time timestamptz, new_shift_id uuid, new_notes text,
  new_break_type text, new_is_auto_punched_out boolean, new_created_by uuid
);
CREATE INDEX IF NOT EXISTS time_punch_history_loc_idx   ON public.time_punch_history (location_id, event_at DESC);
CREATE INDEX IF NOT EXISTS time_punch_history_punch_idx ON public.time_punch_history (punch_id, event_at);
CREATE INDEX IF NOT EXISTS time_punch_history_user_idx  ON public.time_punch_history (user_id, event_at DESC);

-- Access: managers and above, at stores they can see, read only. Nobody writes except the trigger.
ALTER TABLE public.time_punch_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.time_punch_history FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.time_punch_history TO authenticated, service_role;
DROP POLICY IF EXISTS "Managers read punch history at their locations" ON public.time_punch_history;
CREATE POLICY "Managers read punch history at their locations" ON public.time_punch_history
  FOR SELECT TO authenticated
  USING (public.has_role_or_higher(auth.uid(), 'manager') AND public.has_location_access(auth.uid(), location_id));

-- Writer: one row per changed punch.
CREATE OR REPLACE FUNCTION public.trg_time_punch_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_actor uuid; v_src text; v_action text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Self taps (kiosk / own phone / watch: created_by is the worker or empty) get their own tag.
    -- Kept tiny, and a history failure NEVER refuses a tap.
    IF NEW.created_by IS NULL OR NEW.created_by = NEW.user_id THEN
      BEGIN
        INSERT INTO public.time_punch_history (action, actor_id, actor_source, punch_id, user_id, location_id,
          new_user_id, new_location_id, new_punch_type, new_punch_time, new_shift_id, new_notes, new_break_type,
          new_is_auto_punched_out, new_created_by)
        VALUES ('insert', NEW.user_id, 'kiosk', NEW.id, NEW.user_id, NEW.location_id,
          NEW.user_id, NEW.location_id, NEW.punch_type, NEW.punch_time, NEW.shift_id, NEW.notes, NEW.break_type,
          NEW.is_auto_punched_out, NEW.created_by);
      EXCEPTION WHEN others THEN
        RAISE WARNING 'time_punch_history: kiosk insert not logged (%)', SQLERRM;
      END;
      RETURN NULL;
    END IF;
  END IF;

  -- Actor: the delete function stamps it (honored for the service role only); browsers carry their login.
  BEGIN v_actor := nullif(current_setting('app.punch_actor', true), '')::uuid;
  EXCEPTION WHEN others THEN v_actor := NULL; END;
  IF v_actor IS NOT NULL AND coalesce(auth.role(), '') = 'service_role' THEN
    v_src := 'delete_function';
  ELSIF auth.uid() IS NOT NULL THEN
    v_actor := auth.uid(); v_src := 'browser';
  ELSE
    v_actor := NULL; v_src := 'system';
  END IF;

  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.time_punch_history (action, actor_id, actor_source, punch_id, user_id, location_id,
      new_user_id, new_location_id, new_punch_type, new_punch_time, new_shift_id, new_notes, new_break_type,
      new_is_auto_punched_out, new_created_by)
    VALUES ('insert', coalesce(v_actor, NEW.created_by), v_src, NEW.id, NEW.user_id, NEW.location_id,
      NEW.user_id, NEW.location_id, NEW.punch_type, NEW.punch_time, NEW.shift_id, NEW.notes, NEW.break_type,
      NEW.is_auto_punched_out, NEW.created_by);
    RETURN NULL;
  ELSIF TG_OP = 'DELETE' THEN
    INSERT INTO public.time_punch_history (action, actor_id, actor_source, punch_id, user_id, location_id,
      old_punch_type, old_punch_time, old_shift_id, old_notes, old_break_type, old_is_auto_punched_out,
      old_created_by, old_created_at, old_edited_by, old_edited_at)
    VALUES ('delete', v_actor, v_src, OLD.id, OLD.user_id, OLD.location_id,
      OLD.punch_type, OLD.punch_time, OLD.shift_id, OLD.notes, OLD.break_type, OLD.is_auto_punched_out,
      OLD.created_by, OLD.created_at, OLD.edited_by, OLD.edited_at);
    RETURN NULL;
  END IF;

  -- UPDATE: log only real changes to what the punch says.
  IF (OLD.punch_type, OLD.punch_time, OLD.user_id, OLD.location_id, OLD.notes, OLD.break_type, OLD.is_auto_punched_out)
       IS NOT DISTINCT FROM
     (NEW.punch_type, NEW.punch_time, NEW.user_id, NEW.location_id, NEW.notes, NEW.break_type, NEW.is_auto_punched_out)
  THEN
    IF OLD.shift_id IS NOT NULL AND NEW.shift_id IS NULL THEN v_action := 'schedule_change';
    ELSIF OLD.shift_id IS DISTINCT FROM NEW.shift_id THEN v_action := 'update';
    ELSE RETURN NULL;                         -- approval stamps, edited_by/at, labor flags: not an edit
    END IF;
  ELSE
    v_action := 'update';
  END IF;
  INSERT INTO public.time_punch_history (action, actor_id, actor_source, punch_id, user_id, location_id,
    old_punch_type, old_punch_time, old_shift_id, old_notes, old_break_type, old_is_auto_punched_out,
    old_created_by, old_created_at, old_edited_by, old_edited_at,
    new_user_id, new_location_id, new_punch_type, new_punch_time, new_shift_id, new_notes, new_break_type,
    new_is_auto_punched_out, new_created_by)
  VALUES (v_action, v_actor, v_src, OLD.id, OLD.user_id, OLD.location_id,
    OLD.punch_type, OLD.punch_time, OLD.shift_id, OLD.notes, OLD.break_type, OLD.is_auto_punched_out,
    OLD.created_by, OLD.created_at, OLD.edited_by, OLD.edited_at,
    NEW.user_id, NEW.location_id, NEW.punch_type, NEW.punch_time, NEW.shift_id, NEW.notes, NEW.break_type,
    NEW.is_auto_punched_out, NEW.created_by);
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.trg_time_punch_history() FROM PUBLIC, anon, authenticated;

-- Fire last among AFTER row triggers (name order). Updates only wake the function when a logged
-- field changed, so approvals / edited stamps / labor flags never call it.
DROP TRIGGER IF EXISTS trg_zz_time_punch_history_ins ON public.time_punches;
CREATE TRIGGER trg_zz_time_punch_history_ins AFTER INSERT ON public.time_punches
  FOR EACH ROW EXECUTE FUNCTION public.trg_time_punch_history();
DROP TRIGGER IF EXISTS trg_zz_time_punch_history_upd ON public.time_punches;
CREATE TRIGGER trg_zz_time_punch_history_upd AFTER UPDATE ON public.time_punches
  FOR EACH ROW WHEN (
    (OLD.punch_type, OLD.punch_time, OLD.user_id, OLD.location_id, OLD.notes, OLD.break_type, OLD.is_auto_punched_out, OLD.shift_id)
      IS DISTINCT FROM
    (NEW.punch_type, NEW.punch_time, NEW.user_id, NEW.location_id, NEW.notes, NEW.break_type, NEW.is_auto_punched_out, NEW.shift_id))
  EXECUTE FUNCTION public.trg_time_punch_history();
DROP TRIGGER IF EXISTS trg_zz_time_punch_history_del ON public.time_punches;
CREATE TRIGGER trg_zz_time_punch_history_del AFTER DELETE ON public.time_punches
  FOR EACH ROW EXECUTE FUNCTION public.trg_time_punch_history();

-- Append-only history, and no TRUNCATE of punches (TRUNCATE skips row triggers).
CREATE OR REPLACE FUNCTION public.time_punch_history_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN RAISE EXCEPTION '% on % is not allowed (punch history is append-only)', TG_OP, TG_TABLE_NAME USING ERRCODE = '42501'; END $$;
REVOKE EXECUTE ON FUNCTION public.time_punch_history_guard() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_history_append_only ON public.time_punch_history;
CREATE TRIGGER trg_history_append_only BEFORE UPDATE OR DELETE ON public.time_punch_history
  FOR EACH ROW EXECUTE FUNCTION public.time_punch_history_guard();
DROP TRIGGER IF EXISTS trg_history_no_truncate ON public.time_punch_history;
CREATE TRIGGER trg_history_no_truncate BEFORE TRUNCATE ON public.time_punch_history
  FOR EACH STATEMENT EXECUTE FUNCTION public.time_punch_history_guard();
DROP TRIGGER IF EXISTS trg_time_punches_no_truncate ON public.time_punches;
CREATE TRIGGER trg_time_punches_no_truncate BEFORE TRUNCATE ON public.time_punches
  FOR EACH STATEMENT EXECUTE FUNCTION public.time_punch_history_guard();
REVOKE TRUNCATE ON public.time_punches FROM PUBLIC, anon, authenticated;

-- Used only by the delete-time-punches edge function, AFTER it has done its own checks (cap 200,
-- every id exists, caller is manager+ with access to every punch's own store). Adds one thing:
-- it records WHICH manager asked, for the trigger above. Transaction-local setting only.
CREATE OR REPLACE FUNCTION public.delete_time_punches_as(_actor_id uuid, _location_ids uuid[], _punch_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_n integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service role only' USING ERRCODE = '42501';
  END IF;
  IF _actor_id IS NULL THEN
    RAISE EXCEPTION 'actor is required' USING ERRCODE = '22004';
  END IF;
  PERFORM set_config('app.punch_actor', _actor_id::text, true);   -- true = this transaction only
  DELETE FROM public.time_punches WHERE id = ANY(_punch_ids) AND location_id = ANY(_location_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  PERFORM set_config('app.punch_actor', '', true);
  RETURN v_n;
END $$;
REVOKE EXECUTE ON FUNCTION public.delete_time_punches_as(uuid, uuid[], uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_time_punches_as(uuid, uuid[], uuid[]) TO service_role;
