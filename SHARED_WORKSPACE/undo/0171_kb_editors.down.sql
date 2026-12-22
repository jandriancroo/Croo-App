-- Undo 0171: Knowledge Base editors. Restores the 0127 super-admin-only policies.
ALTER POLICY kb_read ON public.kb_articles USING (status = 'published' OR public.is_super_admin(auth.uid()));
ALTER POLICY kb_insert ON public.kb_articles WITH CHECK (public.is_super_admin(auth.uid()));
ALTER POLICY kb_update ON public.kb_articles USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
ALTER POLICY kb_insert ON public.kb_tags WITH CHECK (public.is_super_admin(auth.uid()));
ALTER POLICY kb_update ON public.kb_tags USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
ALTER POLICY kb_insert ON public.kb_article_categories WITH CHECK (public.is_super_admin(auth.uid()));
ALTER POLICY kb_update ON public.kb_article_categories USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
ALTER POLICY kb_insert ON public.kb_article_tags WITH CHECK (public.is_super_admin(auth.uid()));
ALTER POLICY kb_update ON public.kb_article_tags USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
DROP POLICY IF EXISTS kb_editor_unlink ON public.kb_article_categories;
DROP POLICY IF EXISTS kb_editor_unlink ON public.kb_article_tags;
ALTER POLICY kb_images_insert ON storage.objects WITH CHECK (bucket_id = 'kb-images' AND public.is_super_admin(auth.uid()));
DROP FUNCTION IF EXISTS public.is_kb_editor();
DROP TABLE IF EXISTS public.kb_editors;
