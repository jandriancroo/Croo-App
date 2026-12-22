-- 0171: Knowledge Base editors (Johnny Tellez, Jim Doody). Jordan approved on call, Dec 22 2026.
-- Editors can see drafts and create/edit articles, tags, article links and upload screenshots.
-- DELETE on kb_articles, kb_categories, kb_tags and kb-images stays super admin only.
-- No settings screen: turn an editor off with  UPDATE public.kb_editors SET enabled = false WHERE user_id = '<id>';

CREATE TABLE IF NOT EXISTS public.kb_editors (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.kb_editors ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.kb_editors FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.kb_editors TO service_role;

INSERT INTO public.kb_editors (user_id, enabled, note)
SELECT p.id, true, 'KB editor approved by Jordan 2026-12-22'
FROM public.profiles p
WHERE p.id IN ('6db8bfef-a843-406c-a9e8-21f965ea2168', '6d203023-0898-451b-a04c-bb875188a2b4')
ON CONFLICT (user_id) DO NOTHING;

-- True for the super admin or an enabled allowlisted editor. Only answers about the caller.
CREATE OR REPLACE FUNCTION public.is_kb_editor()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    public.is_super_admin(auth.uid())
    OR EXISTS (SELECT 1 FROM public.kb_editors e WHERE e.user_id = auth.uid() AND e.enabled)
  )
$$;
REVOKE EXECUTE ON FUNCTION public.is_kb_editor() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_kb_editor() TO authenticated;

-- Read drafts
ALTER POLICY kb_read ON public.kb_articles USING (status = 'published' OR public.is_kb_editor());

-- Create / edit articles
ALTER POLICY kb_insert ON public.kb_articles WITH CHECK (public.is_kb_editor());
ALTER POLICY kb_update ON public.kb_articles USING (public.is_kb_editor()) WITH CHECK (public.is_kb_editor());

-- Tags: editor "add tag" upserts kb_tags
ALTER POLICY kb_insert ON public.kb_tags WITH CHECK (public.is_kb_editor());
ALTER POLICY kb_update ON public.kb_tags USING (public.is_kb_editor()) WITH CHECK (public.is_kb_editor());

-- Article <-> category / tag links: add, and remove links when editing an article
ALTER POLICY kb_insert ON public.kb_article_categories WITH CHECK (public.is_kb_editor());
ALTER POLICY kb_update ON public.kb_article_categories USING (public.is_kb_editor()) WITH CHECK (public.is_kb_editor());
ALTER POLICY kb_insert ON public.kb_article_tags WITH CHECK (public.is_kb_editor());
ALTER POLICY kb_update ON public.kb_article_tags USING (public.is_kb_editor()) WITH CHECK (public.is_kb_editor());

-- Removing a category/tag FROM an article deletes only the link row (not the article, category or tag).
DROP POLICY IF EXISTS kb_editor_unlink ON public.kb_article_categories;
CREATE POLICY kb_editor_unlink ON public.kb_article_categories FOR DELETE TO authenticated
  USING (public.is_kb_editor() AND NOT public.is_super_admin(auth.uid()));
DROP POLICY IF EXISTS kb_editor_unlink ON public.kb_article_tags;
CREATE POLICY kb_editor_unlink ON public.kb_article_tags FOR DELETE TO authenticated
  USING (public.is_kb_editor() AND NOT public.is_super_admin(auth.uid()));

-- Screenshot uploads
ALTER POLICY kb_images_insert ON storage.objects WITH CHECK (bucket_id = 'kb-images' AND public.is_kb_editor());

-- Unchanged on purpose (super admin only):
--   kb_delete on kb_articles, kb_categories, kb_tags, kb_article_categories, kb_article_tags
--   kb_insert/kb_update/kb_delete on kb_categories
--   kb_images_update, kb_images_delete
