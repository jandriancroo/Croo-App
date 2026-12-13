CREATE OR REPLACE FUNCTION public.get_current_wages_batch(p_user_ids uuid[], p_date date DEFAULT CURRENT_DATE, _location_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(user_id uuid, hourly_wage numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_privileged boolean; v_sm boolean; v_loc uuid; v_blend numeric := 15.00;
BEGIN
  v_privileged := auth.uid() IS NOT NULL AND public.has_role_or_higher(auth.uid(), 'manager');
  v_sm := auth.uid() IS NOT NULL AND NOT v_privileged
          AND public.get_user_role(auth.uid()) = 'scheduling_manager'::public.app_role;
  IF v_sm THEN
    v_loc := coalesce(_location_id,
      (SELECT ul.location_id FROM public.user_locations ul WHERE ul.user_id = auth.uid() ORDER BY ul.created_at, ul.id LIMIT 1));
    IF v_loc IS NOT NULL AND public.has_location_access(auth.uid(), v_loc) THEN
      v_blend := public.store_blended_rate(v_loc, p_date);
    END IF;
  END IF;
  RETURN QUERY
  SELECT
    u.id AS user_id,
    CASE WHEN v_privileged OR u.id = auth.uid() THEN
      COALESCE(
        (SELECT wh.hourly_wage FROM wage_history wh
          WHERE wh.user_id = u.id AND wh.effective_date <= p_date
          ORDER BY wh.effective_date DESC LIMIT 1),
        p.hourly_wage, 15.00)
    WHEN v_sm THEN v_blend
    ELSE 15.00 END AS hourly_wage
  FROM unnest(p_user_ids) AS u(id)
  LEFT JOIN profiles p ON p.id = u.id;
END;
$function$
