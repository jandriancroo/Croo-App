-- Dash checklist card: count answered items on the server.
-- Jordan approved 12/28 ~8:54 PM PT ("Yeah" to starting the undercount fix).
--
-- Bug: useChecklistCompletion fetched every answer row for the scoring window and
-- counted them in the browser. The API caps each read at its max-rows limit, with no
-- error. For week/month-scored lists the window holds more rows than that at busy
-- stores (12/28: Georgetown ~2,560 and Hayward ~2,440 answers this month), so the
-- card counted a partial list and showed a lower score than the crew earned.
--
-- Fix: return one row per checklist with the distinct answered item ids inside each
-- checklist's own window. At most one row per checklist, so the cap can't be hit.
-- Same rule the browser used: answer created_at >= start and <= end, submission at
-- this store for that checklist.
-- SECURITY INVOKER: the caller's own read policies still decide what they can see.
-- Returns item ids only: no answer text, photos, temperatures or names.
-- Undo: SHARED_WORKSPACE/undo/checklist_answered_items.down.sql

CREATE OR REPLACE FUNCTION public.get_checklist_answered_items(_location_id uuid, _windows jsonb)
RETURNS TABLE(checklist_id uuid, item_ids uuid[])
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path TO 'public'
AS $function$
  SELECT w.checklist_id, array_agg(DISTINCT r.item_id) AS item_ids
  FROM jsonb_to_recordset(COALESCE(_windows, '[]'::jsonb))
       AS w(checklist_id uuid, start_at timestamptz, end_at timestamptz)
  JOIN public.checklist_submissions s
    ON s.checklist_id = w.checklist_id
   AND s.location_id = _location_id
  JOIN public.checklist_responses r
    ON r.submission_id = s.id
   AND r.created_at >= w.start_at
   AND r.created_at <= w.end_at
  GROUP BY w.checklist_id
$function$;

REVOKE ALL ON FUNCTION public.get_checklist_answered_items(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_checklist_answered_items(uuid, jsonb) TO authenticated, service_role;
