CREATE OR REPLACE FUNCTION public.get_current_wage(p_user_id uuid, p_date date DEFAULT CURRENT_DATE, _location_id uuid DEFAULT NULL::uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_wage numeric; v_loc uuid;
BEGIN
  IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id
     AND public.get_user_role(auth.uid()) = 'scheduling_manager'::public.app_role THEN
    v_loc := coalesce(_location_id,
      (SELECT ul.location_id FROM public.user_locations ul WHERE ul.user_id = auth.uid() ORDER BY ul.created_at, ul.id LIMIT 1));
    IF v_loc IS NULL OR NOT public.has_location_access(auth.uid(), v_loc) THEN RETURN 15.00; END IF;
    RETURN public.store_blended_rate(v_loc, p_date);
  END IF;
  IF auth.uid() IS NULL OR (auth.uid() <> p_user_id AND NOT public.has_role_or_higher(auth.uid(), 'manager')) THEN
    RETURN 15.00;
  END IF;
  SELECT hourly_wage INTO v_wage FROM public.wage_history
   WHERE user_id = p_user_id AND effective_date <= p_date
   ORDER BY effective_date DESC LIMIT 1;
  IF v_wage IS NULL THEN
    SELECT hourly_wage INTO v_wage FROM public.profiles WHERE id = p_user_id;
  END IF;
  RETURN COALESCE(v_wage, 15.00);
END;
$function$
