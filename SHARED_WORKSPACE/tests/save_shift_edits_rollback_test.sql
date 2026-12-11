-- Self-rolling-back DB test for public.save_shift_edits (migration 0140). Run as one statement via Lovable query_database.
-- Uses ONLY the [TEST] Sandbox store and the test account 'Tabletcheck Sandboxtest'. Ends with RAISE on purpose: nothing is kept.
-- Last run 2026-12-10 ~6:40 PM PT (function NOT yet applied; created inside the block): all checks true.
DO $test$
DECLARE
  v_loc uuid := '150cfede-666a-4b5f-ae01-5bfb7bb39635';
  v_u uuid := 'afd68810-005c-487f-95e4-686b96dce496';
  v_in uuid; v_bs uuid; v_be uuid; v_be2 uuid; v_out uuid;
  v_exp jsonb; v_from timestamptz; v_to timestamptz;
  v_res text := '';
  v_err text;
  v_row record;
  v_role_ok boolean := true;
BEGIN
  EXECUTE $mig$CREATE OR REPLACE FUNCTION public.save_shift_edits(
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
$$$mig$;
  INSERT INTO user_roles(user_id, role) VALUES (v_u, 'manager');
  INSERT INTO time_punches(user_id, location_id, punch_type, punch_time, created_by) VALUES (v_u, v_loc, 'clock_in', '2026-12-09 09:00:17-08', v_u) RETURNING id INTO v_in;
  INSERT INTO time_punches(user_id, location_id, punch_type, punch_time, notes, created_by) VALUES (v_u, v_loc, 'break_start', '2026-12-09 12:00:41-08', '30 minute unpaid break', v_u) RETURNING id INTO v_bs;
  INSERT INTO time_punches(user_id, location_id, punch_type, punch_time, notes, created_by) VALUES (v_u, v_loc, 'break_end', '2026-12-09 12:30:05-08', '30 minute unpaid break', v_u) RETURNING id INTO v_be;
  INSERT INTO time_punches(user_id, location_id, punch_type, punch_time, notes, created_by) VALUES (v_u, v_loc, 'break_end', '2026-12-09 12:30:48-08', '30 minute unpaid break', v_u) RETURNING id INTO v_be2;
  INSERT INTO time_punches(user_id, location_id, punch_type, punch_time, created_by) VALUES (v_u, v_loc, 'clock_out', '2026-12-09 17:00:59-08', v_u) RETURNING id INTO v_out;
  v_from := '2026-12-09 08:59:17-08'; v_to := '2026-12-10 03:00:17-08';
  SELECT jsonb_agg(jsonb_build_object('id',id,'punch_type',punch_type,'punch_time',punch_time,'notes',notes)) INTO v_exp FROM time_punches WHERE id IN (v_in,v_bs,v_be,v_be2,v_out);

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', v_u::text, true);
  BEGIN PERFORM set_config('role', 'authenticated', true); EXCEPTION WHEN others THEN v_role_ok := false; END;
  v_res := v_res || 'role_authenticated=' || v_role_ok || '; uid=' || (auth.uid() = v_u) || '; ';

  -- A: clock-out only
  PERFORM public.save_shift_edits(v_loc, v_u, v_exp, v_from, v_to, '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('id', v_out, 'punch_time', '2026-12-09T17:30:00-08:00', 'is_auto_punched_out', false)), '{}'::uuid[]);
  SELECT punch_time, edited_at INTO v_row FROM time_punches WHERE id = v_in;
  v_res := v_res || 'A_in_untouched=' || (v_row.punch_time = '2026-12-09 09:00:17-08' AND v_row.edited_at IS NULL) || '; ';
  SELECT punch_time, edited_by INTO v_row FROM time_punches WHERE id = v_out;
  v_res := v_res || 'A_out_moved=' || (v_row.punch_time = '2026-12-09 17:30:00-08' AND v_row.edited_by = v_u) || '; ';
  v_res := v_res || 'B_dup_end_kept=' || EXISTS(SELECT 1 FROM time_punches WHERE id = v_be2) || '; ';

  SELECT jsonb_agg(jsonb_build_object('id',id,'punch_type',punch_type,'punch_time',punch_time,'notes',notes)) INTO v_exp FROM time_punches WHERE id IN (v_in,v_bs,v_be,v_be2,v_out);

  -- F: notes on every copy
  PERFORM public.save_shift_edits(v_loc, v_u, v_exp, v_from, v_to, '[]'::jsonb,
    jsonb_build_array(jsonb_build_object('id', v_bs, 'notes', '10 minute paid break'), jsonb_build_object('id', v_be, 'notes', '10 minute paid break'), jsonb_build_object('id', v_be2, 'notes', '10 minute paid break')), '{}'::uuid[]);
  v_res := v_res || 'F_all_copies=' || ((SELECT count(*) FROM time_punches WHERE id IN (v_bs,v_be,v_be2) AND notes = '10 minute paid break') = 3) || '; ';
  SELECT jsonb_agg(jsonb_build_object('id',id,'punch_type',punch_type,'punch_time',punch_time,'notes',notes)) INTO v_exp FROM time_punches WHERE id IN (v_in,v_bs,v_be,v_be2,v_out);

  -- D: one bad insert -> the valid update in the same call must not stick
  BEGIN
    PERFORM public.save_shift_edits(v_loc, v_u, v_exp, v_from, v_to,
      jsonb_build_array(jsonb_build_object('punch_type', 'bogus', 'punch_time', '2026-12-09T13:00:00-08:00')),
      jsonb_build_array(jsonb_build_object('id', v_in, 'punch_time', '2026-12-09T08:00:00-08:00')), '{}'::uuid[]);
    v_res := v_res || 'D=NO_ERROR(bad); ';
  EXCEPTION WHEN others THEN
    v_res := v_res || 'D_err=' || SQLERRM || '; D_nothing_changed=' || ((SELECT punch_time FROM time_punches WHERE id = v_in) = '2026-12-09 09:00:17-08') || '; ';
  END;

  -- G: tablet tap lands after the dialog opened -> STALE_SHIFT, nothing written
  INSERT INTO time_punches(user_id, location_id, punch_type, punch_time, created_by) VALUES (v_u, v_loc, 'break_start', '2026-12-09 15:00:02-08', v_u);
  BEGIN
    PERFORM public.save_shift_edits(v_loc, v_u, v_exp, v_from, v_to, '[]'::jsonb,
      jsonb_build_array(jsonb_build_object('id', v_out, 'punch_time', '2026-12-09T18:00:00-08:00')), '{}'::uuid[]);
    v_res := v_res || 'G=NO_ERROR(bad); ';
  EXCEPTION WHEN others THEN
    v_res := v_res || 'G_err=' || SQLERRM || '; G_no_overwrite=' || ((SELECT punch_time FROM time_punches WHERE id = v_out) = '2026-12-09 17:30:00-08') || '; ';
  END;
  SELECT jsonb_agg(jsonb_build_object('id',id,'punch_type',punch_type,'punch_time',punch_time,'notes',notes)) INTO v_exp FROM time_punches WHERE user_id = v_u AND location_id = v_loc AND punch_time BETWEEN v_from AND v_to;

  -- INVALID_PUNCH: delete an id not in the snapshot
  BEGIN
    PERFORM public.save_shift_edits(v_loc, v_u, v_exp, v_from, v_to, '[]'::jsonb, '[]'::jsonb, ARRAY[gen_random_uuid()]);
    v_res := v_res || 'INV=NO_ERROR(bad); ';
  EXCEPTION WHEN others THEN v_res := v_res || 'INV_err=' || SQLERRM || '; '; END;

  -- delete only the removed line (bs + be + be2), the extra tap stays
  PERFORM public.save_shift_edits(v_loc, v_u, v_exp, v_from, v_to, '[]'::jsonb, '[]'::jsonb, ARRAY[v_bs, v_be, v_be2]);
  v_res := v_res || 'del_line_only=' || ((SELECT count(*) FROM time_punches WHERE user_id = v_u AND location_id = v_loc AND punch_time BETWEEN v_from AND v_to) = 3) || '; ';

  -- FORBIDDEN: caller without role/access
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  BEGIN
    PERFORM public.save_shift_edits(v_loc, v_u, '[]'::jsonb, NULL, NULL, '[]'::jsonb, '[]'::jsonb, '{}'::uuid[]);
    v_res := v_res || 'FORB=NO_ERROR(bad); ';
  EXCEPTION WHEN others THEN v_res := v_res || 'FORB_err=' || SQLERRM || '; '; END;

  RAISE EXCEPTION 'ROLLBACK_TEST_RESULTS: %', v_res;
END
$test$;