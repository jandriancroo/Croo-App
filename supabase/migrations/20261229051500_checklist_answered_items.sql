-- Checklist progress from one server source: which items are done, per checklist.
-- Jordan approved 12/28 ~9:00 PM PT: punch clock iPads may see which tasks are done
-- at their own store (item ids only), and the Dash + punch clock manager screen use
-- the same source.
--
-- Bugs fixed:
-- 1) Punch clock manager screen "Checklists" box always read 0 done on paired iPads.
--    The iPad's device login can read checklist_submissions at its store but no
--    checklist_responses (live 12/28: Georgetown iPad saw 8 submissions, 0 of 101 answers).
-- 2) That screen counted by submission submitted_at (stamped when a list is first
--    opened) while the Dash counted by each answer's created_at, so the two disagreed.
-- 3) The Dash fetched every answer row and counted in the browser; one row per
--    checklist here means the API max-rows cap can never cut a count short.
--
-- Returns one row per checklist: the distinct answered item ids inside that
-- checklist's own window (answer created_at >= start and <= end), at that store.
-- No answer text, photos, temperatures, names or timestamps leave the server.
--
-- Access (checked once, before any row is read):
--   - the store is in the caller's own store list (public.my_location_ids(), same
--     rule as the checklist read policies), or
--   - the caller is a live paired punch device for exactly that store.
--   Anyone else, anon, or a store mismatch gets zero rows.
-- Undo: SHARED_WORKSPACE/undo/checklist_answered_items.down.sql

CREATE OR REPLACE FUNCTION public.get_checklist_answered_items(_location_id uuid, _windows jsonb)
RETURNS TABLE(checklist_id uuid, item_ids uuid[])
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH allowed AS (
    SELECT (
      auth.uid() IS NOT NULL
      AND _location_id IS NOT NULL
      AND (
        _location_id = ANY (public.my_location_ids())
        OR (public.is_punch_device(auth.uid())
            AND public.punch_device_location(auth.uid()) = _location_id)
      )
    ) AS ok
  )
  SELECT w.checklist_id, array_agg(DISTINCT r.item_id) AS item_ids
  FROM allowed
  CROSS JOIN jsonb_to_recordset(COALESCE(_windows, '[]'::jsonb))
       AS w(checklist_id uuid, start_at timestamptz, end_at timestamptz)
  JOIN public.checklist_submissions s
    ON s.checklist_id = w.checklist_id
   AND s.location_id = _location_id
  JOIN public.checklist_responses r
    ON r.submission_id = s.id
   AND r.created_at >= w.start_at
   AND r.created_at <= w.end_at
  WHERE allowed.ok
  GROUP BY w.checklist_id
$function$;

REVOKE ALL ON FUNCTION public.get_checklist_answered_items(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_checklist_answered_items(uuid, jsonb) TO authenticated, service_role;
