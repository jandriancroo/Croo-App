-- Pinned posts drop off the pinned row after 14 days. pinned_at records when the pin was (re)set.
ALTER TABLE public.announcement_posts ADD COLUMN IF NOT EXISTS pinned_at timestamptz;

UPDATE public.announcement_posts SET pinned_at = created_at WHERE pinned AND pinned_at IS NULL;

CREATE OR REPLACE FUNCTION public.stamp_announcement_pinned_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.pinned THEN NEW.pinned_at := now(); END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS stamp_announcement_pinned_at ON public.announcement_posts;
CREATE TRIGGER stamp_announcement_pinned_at
  BEFORE INSERT OR UPDATE OF pinned ON public.announcement_posts
  FOR EACH ROW EXECUTE FUNCTION public.stamp_announcement_pinned_at();
