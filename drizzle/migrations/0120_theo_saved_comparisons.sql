CREATE TABLE public.theo_saved_comparisons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  prompt text NOT NULL CHECK (char_length(btrim(prompt)) BETWEEN 1 AND 500),
  pinned boolean NOT NULL DEFAULT false,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.theo_saved_comparisons TO authenticated;
GRANT ALL ON public.theo_saved_comparisons TO service_role;
ALTER TABLE public.theo_saved_comparisons ENABLE ROW LEVEL SECURITY;
CREATE POLICY theo_saved_select ON public.theo_saved_comparisons FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY theo_saved_insert ON public.theo_saved_comparisons FOR INSERT TO authenticated WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY theo_saved_update ON public.theo_saved_comparisons FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));
CREATE POLICY theo_saved_delete ON public.theo_saved_comparisons FOR DELETE TO authenticated USING (user_id = (select auth.uid()));
CREATE INDEX theo_saved_comparisons_user_order_idx ON public.theo_saved_comparisons (user_id, sort_order, created_at DESC);
CREATE FUNCTION public.guard_theo_saved_comparison() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('theo_saved:' || NEW.user_id::text, 0));
    IF (SELECT count(*) FROM public.theo_saved_comparisons WHERE user_id = NEW.user_id) >= 20 THEN
      RAISE EXCEPTION 'You can save at most 20 Theo dashboards.' USING ERRCODE = '23514';
    END IF;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.guard_theo_saved_comparison() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_theo_saved_comparison() TO service_role;
CREATE TRIGGER guard_theo_saved_comparison BEFORE INSERT OR UPDATE ON public.theo_saved_comparisons FOR EACH ROW EXECUTE FUNCTION public.guard_theo_saved_comparison();
COMMENT ON COLUMN public.theo_saved_comparisons.user_id IS 'Owner UUID; intentionally no foreign key to managed auth tables. RLS isolates owners.';