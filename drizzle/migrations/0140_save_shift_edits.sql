-- Edit Shift (Time Tracking): ONE all-or-nothing save, with the "did this shift change while I was
-- editing?" check inside the same transaction. Requested by Jordan 2026-12-10 (Part 2 review
-- follow-ups #2 and #7). Written by Ryan (Grok Bot).
--
-- ADDITIVE ONLY: one new function. No table, policy, trigger or existing row is touched.
-- SECURITY INVOKER: runs as the signed-in manager, so the existing time_punches RLS policies and
--   every existing trigger (approval guards, manager duplicate guard, shift id resolver, labor cache
--   stale marks) keep firing exactly as they do for the old per-row browser writes.
-- Raw punches stay as tapped: the function only changes rows the browser lists, and only
--   punch_time / notes / is_auto_punched_out (+ edited_by / edited_at stamp).
--
-- Errors (the browser maps these to friendly text):
--   FORBIDDEN      caller is not super admin / admin / manager with access to the store (42501)
--   STALE_SHIFT    the punches changed since the dialog opened (kiosk tap or another manager)
--   INVALID_PUNCH  an id is not part of this person's punches at this store, bad type, or > 200 changes
-- Any error rolls back everything: no half-saved shift.
--
-- Undo: DROP FUNCTION IF EXISTS public.save_shift_edits(uuid, uuid, jsonb, timestamptz, timestamptz, jsonb, jsonb, uuid[]);
--   (only after the browser code that calls it has been reverted and published)

CREATE OR REPLACE FUNCTION public.save_shift_edits(
  p_location_id uuid,
  p_user_id uuid,
  p_expected jsonb,
  p_window_from timestamptz,
  p_window_to timestamptz,
  p_inserts jsonb,
  p_updates jsonb,
  p_delete_ids uuid[]
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_expected_ids uuid[];
  v_last_expected timestamptz;
  v_end timestamptz;
  v_n int;
  v_deleted int := 0;
  v_updated int := 0;
  v_inserted int := 0;
  r jsonb;
BEGIN
  -- 1) Who may save: same rule as the "Admins can manage punches at their locations" policy.
  IF v_uid IS NULL OR p_location_id IS NULL OR p_user_id IS NULL OR NOT (
       public.is_super_admin(v_uid)
       OR ((public.has_role(v_uid, 'admin') OR public.has_role(v_uid, 'manager'))
           AND public.has_location_access(v_uid, p_location_id))
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  p_expected   := COALESCE(p_expected, '[]'::jsonb);
  p_inserts    := COALESCE(p_inserts, '[]'::jsonb);
  p_updates    := COALESCE(p_updates, '[]'::jsonb);
  p_delete_ids := COALESCE(p_delete_ids, '{}'::uuid[]);
  IF jsonb_typeof(p_expected) <> 'array' OR jsonb_typeof(p_inserts) <> 'array' OR jsonb_typeof(p_updates) <> 'array' THEN
    RAISE EXCEPTION 'INVALID_PUNCH: bad payload';
  END IF;
  IF jsonb_array_length(p_inserts) + jsonb_array_length(p_updates) + cardinality(p_delete_ids) > 200 THEN
    RAISE EXCEPTION 'INVALID_PUNCH: too many changes';
  END IF;

  -- 2) One save at a time per person+store, then lock the rows we compare against.
  PERFORM pg_advisory_xact_lock(hashtext('shift_edit:' || p_user_id::text || ':' || p_location_id::text));

  SELECT COALESCE(array_agg((e->>'id')::uuid), '{}'::uuid[]), max((e->>'punch_time')::timestamptz)
    INTO v_expected_ids, v_last_expected
    FROM jsonb_array_elements(p_expected) e;

  PERFORM 1 FROM public.time_punches t
   WHERE t.user_id = p_user_id AND t.location_id = p_location_id
     AND (t.id = ANY (v_expected_ids) OR (t.punch_time >= p_window_from AND t.punch_time <= p_window_to))
   FOR UPDATE;

  -- 3) Stale check, in the same transaction as the writes (mirrors punchEditGuard.scopeToSnapshot).
  IF jsonb_array_length(p_expected) > 0 THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_expected) e
      LEFT JOIN public.time_punches t
        ON t.id = (e->>'id')::uuid AND t.user_id = p_user_id AND t.location_id = p_location_id
      WHERE t.id IS NULL
         OR t.punch_type IS DISTINCT FROM (e->>'punch_type')
         OR t.punch_time IS DISTINCT FROM (e->>'punch_time')::timestamptz
         OR COALESCE(t.notes, '') <> COALESCE(e->>'notes', '')
    ) THEN
      RAISE EXCEPTION 'STALE_SHIFT';
    END IF;

    -- A punch that appeared inside the shift's window (e.g. a tablet tap) also counts. The window
    -- stops at the next clock-in that is not ours and is later than our last punch (a different shift).
    SELECT min(t.punch_time) INTO v_end
      FROM public.time_punches t
     WHERE t.user_id = p_user_id AND t.location_id = p_location_id
       AND t.punch_type = 'clock_in' AND NOT (t.id = ANY (v_expected_ids))
       AND t.punch_time > v_last_expected AND t.punch_time <= p_window_to;
    IF EXISTS (
      SELECT 1 FROM public.time_punches t
       WHERE t.user_id = p_user_id AND t.location_id = p_location_id
         AND NOT (t.id = ANY (v_expected_ids))
         AND t.punch_time >= p_window_from
         AND t.punch_time < COALESCE(v_end, p_window_to + interval '1 microsecond')
    ) THEN
      RAISE EXCEPTION 'STALE_SHIFT';
    END IF;
  END IF;

  -- 4) Every update/delete id must be one of the punches the dialog opened with (this person, this store).
  IF EXISTS (
    SELECT 1 FROM (
      SELECT d AS id FROM unnest(p_delete_ids) d
      UNION ALL
      SELECT NULLIF(u->>'id', '')::uuid FROM jsonb_array_elements(p_updates) u
    ) x
    WHERE x.id IS NULL OR NOT (x.id = ANY (v_expected_ids))
  ) THEN
    RAISE EXCEPTION 'INVALID_PUNCH';
  END IF;

  -- 5a) Deletes (only ids the manager removed)
  IF cardinality(p_delete_ids) > 0 THEN
    DELETE FROM public.time_punches t
     WHERE t.id = ANY (p_delete_ids) AND t.user_id = p_user_id AND t.location_id = p_location_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    IF v_deleted <> (SELECT count(DISTINCT d) FROM unnest(p_delete_ids) d) THEN
      RAISE EXCEPTION 'INVALID_PUNCH: delete blocked';
    END IF;
  END IF;

  -- 5b) Updates: only punch_time, notes, is_auto_punched_out + the edit stamp.
  FOR r IN SELECT * FROM jsonb_array_elements(p_updates) LOOP
    IF EXISTS (SELECT 1 FROM jsonb_object_keys(r) k WHERE k NOT IN ('id', 'punch_time', 'notes', 'is_auto_punched_out'))
       OR (r ? 'punch_time' AND jsonb_typeof(r->'punch_time') <> 'string') THEN
      RAISE EXCEPTION 'INVALID_PUNCH: bad update';
    END IF;
    UPDATE public.time_punches t SET
      punch_time = CASE WHEN r ? 'punch_time' THEN (r->>'punch_time')::timestamptz ELSE t.punch_time END,
      notes = CASE WHEN r ? 'notes' THEN r->>'notes' ELSE t.notes END,
      is_auto_punched_out = CASE WHEN r ? 'is_auto_punched_out' THEN (r->>'is_auto_punched_out')::boolean ELSE t.is_auto_punched_out END,
      edited_by = v_uid,
      edited_at = v_now
     WHERE t.id = (r->>'id')::uuid AND t.user_id = p_user_id AND t.location_id = p_location_id;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'INVALID_PUNCH: update blocked';
    END IF;
    v_updated := v_updated + 1;
  END LOOP;

  -- 5c) Inserts: always this person, this store, created by the caller.
  FOR r IN SELECT * FROM jsonb_array_elements(p_inserts) LOOP
    IF COALESCE(r->>'punch_type', '') NOT IN ('clock_in', 'clock_out', 'break_start', 'break_end')
       OR jsonb_typeof(r->'punch_time') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'INVALID_PUNCH: bad insert';
    END IF;
    INSERT INTO public.time_punches (user_id, location_id, punch_type, punch_time, notes, shift_id, created_by)
    VALUES (p_user_id, p_location_id, r->>'punch_type', (r->>'punch_time')::timestamptz,
            r->>'notes', NULLIF(r->>'shift_id', '')::uuid, v_uid);
    v_inserted := v_inserted + 1;
  END LOOP;

  RETURN jsonb_build_object('deleted', v_deleted, 'updated', v_updated, 'inserted', v_inserted);
END;
$$;

REVOKE ALL ON FUNCTION public.save_shift_edits(uuid, uuid, jsonb, timestamptz, timestamptz, jsonb, jsonb, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_shift_edits(uuid, uuid, jsonb, timestamptz, timestamptz, jsonb, jsonb, uuid[]) TO authenticated;

COMMENT ON FUNCTION public.save_shift_edits(uuid, uuid, jsonb, timestamptz, timestamptz, jsonb, jsonb, uuid[]) IS
  'Edit Shift all-or-nothing save (SECURITY INVOKER; RLS + triggers apply). Stale check and writes in one transaction.';
