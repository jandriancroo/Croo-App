CREATE TABLE public.kb_categories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, app_section text, sort_order int NOT NULL, created_at timestamptz DEFAULT now());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_categories TO authenticated;
GRANT ALL ON public.kb_categories TO service_role;
REVOKE ALL ON public.kb_categories FROM anon;
ALTER TABLE public.kb_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY kb_read ON public.kb_categories FOR SELECT TO authenticated USING (true);
CREATE POLICY kb_insert ON public.kb_categories FOR INSERT TO authenticated WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_update ON public.kb_categories FOR UPDATE TO authenticated USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_delete ON public.kb_categories FOR DELETE TO authenticated USING (public.is_super_admin(auth.uid()));
CREATE TABLE public.kb_articles (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, slug text UNIQUE NOT NULL, body text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')), created_by uuid, updated_by uuid, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), tags_text text NOT NULL DEFAULT '', search_vector tsvector GENERATED ALWAYS AS (setweight(to_tsvector('english', coalesce(title,'')),'A') || setweight(to_tsvector('english', coalesce(tags_text,'')),'B') || setweight(to_tsvector('english', coalesce(body,'')),'C')) STORED);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_articles TO authenticated;
GRANT ALL ON public.kb_articles TO service_role;
REVOKE ALL ON public.kb_articles FROM anon;
ALTER TABLE public.kb_articles ENABLE ROW LEVEL SECURITY;
CREATE POLICY kb_read ON public.kb_articles FOR SELECT TO authenticated USING (status = 'published' OR public.is_super_admin(auth.uid()));
CREATE POLICY kb_insert ON public.kb_articles FOR INSERT TO authenticated WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_update ON public.kb_articles FOR UPDATE TO authenticated USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_delete ON public.kb_articles FOR DELETE TO authenticated USING (public.is_super_admin(auth.uid()));
CREATE TABLE public.kb_tags (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_tags TO authenticated;
GRANT ALL ON public.kb_tags TO service_role;
REVOKE ALL ON public.kb_tags FROM anon;
ALTER TABLE public.kb_tags ENABLE ROW LEVEL SECURITY;
CREATE POLICY kb_read ON public.kb_tags FOR SELECT TO authenticated USING (true);
CREATE POLICY kb_insert ON public.kb_tags FOR INSERT TO authenticated WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_update ON public.kb_tags FOR UPDATE TO authenticated USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_delete ON public.kb_tags FOR DELETE TO authenticated USING (public.is_super_admin(auth.uid()));
CREATE TABLE public.kb_article_categories (article_id uuid REFERENCES public.kb_articles(id) ON DELETE CASCADE, category_id uuid REFERENCES public.kb_categories(id) ON DELETE CASCADE, PRIMARY KEY(article_id, category_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_article_categories TO authenticated;
GRANT ALL ON public.kb_article_categories TO service_role;
REVOKE ALL ON public.kb_article_categories FROM anon;
ALTER TABLE public.kb_article_categories ENABLE ROW LEVEL SECURITY;
CREATE POLICY kb_read ON public.kb_article_categories FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.kb_articles a WHERE a.id = article_id));
CREATE POLICY kb_insert ON public.kb_article_categories FOR INSERT TO authenticated WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_update ON public.kb_article_categories FOR UPDATE TO authenticated USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_delete ON public.kb_article_categories FOR DELETE TO authenticated USING (public.is_super_admin(auth.uid()));
CREATE TABLE public.kb_article_tags (article_id uuid REFERENCES public.kb_articles(id) ON DELETE CASCADE, tag_id uuid REFERENCES public.kb_tags(id) ON DELETE CASCADE, PRIMARY KEY(article_id, tag_id));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.kb_article_tags TO authenticated;
GRANT ALL ON public.kb_article_tags TO service_role;
REVOKE ALL ON public.kb_article_tags FROM anon;
ALTER TABLE public.kb_article_tags ENABLE ROW LEVEL SECURITY;
CREATE POLICY kb_read ON public.kb_article_tags FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.kb_articles a WHERE a.id = article_id));
CREATE POLICY kb_insert ON public.kb_article_tags FOR INSERT TO authenticated WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_update ON public.kb_article_tags FOR UPDATE TO authenticated USING (public.is_super_admin(auth.uid())) WITH CHECK (public.is_super_admin(auth.uid()));
CREATE POLICY kb_delete ON public.kb_article_tags FOR DELETE TO authenticated USING (public.is_super_admin(auth.uid()));
CREATE INDEX kb_articles_search_idx ON public.kb_articles USING gin(search_vector);
CREATE INDEX kb_article_categories_category_idx ON public.kb_article_categories(category_id);
CREATE INDEX kb_article_tags_tag_idx ON public.kb_article_tags(tag_id);
CREATE FUNCTION public.kb_stamp_article() RETURNS trigger LANGUAGE plpgsql SET search_path = public, pg_temp AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TRIGGER kb_article_updated BEFORE UPDATE ON public.kb_articles FOR EACH ROW EXECUTE FUNCTION public.kb_stamp_article();
CREATE FUNCTION public.kb_sync_tags() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME = 'kb_tags' THEN
  UPDATE public.kb_articles a SET tags_text = coalesce((SELECT string_agg(t.name, ' ' ORDER BY t.name) FROM public.kb_article_tags j JOIN public.kb_tags t ON t.id=j.tag_id WHERE j.article_id=a.id),'') WHERE a.id IN (SELECT article_id FROM public.kb_article_tags WHERE tag_id=NEW.id);
 ELSE
  UPDATE public.kb_articles a SET tags_text = coalesce((SELECT string_agg(t.name, ' ' ORDER BY t.name) FROM public.kb_article_tags j JOIN public.kb_tags t ON t.id=j.tag_id WHERE j.article_id=a.id),'') WHERE a.id = CASE WHEN TG_OP='DELETE' THEN OLD.article_id ELSE NEW.article_id END;
 END IF;
 RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION public.kb_sync_tags() FROM PUBLIC, anon;
CREATE TRIGGER kb_tags_link_sync AFTER INSERT OR DELETE ON public.kb_article_tags FOR EACH ROW EXECUTE FUNCTION public.kb_sync_tags();
CREATE TRIGGER kb_tags_rename_sync AFTER UPDATE OF name ON public.kb_tags FOR EACH ROW EXECUTE FUNCTION public.kb_sync_tags();
CREATE FUNCTION public.search_kb(q text) RETURNS TABLE(id uuid,title text,slug text,match_type text,rank real,title_hl text,snippet_hl text)
LANGUAGE sql SECURITY INVOKER STABLE SET search_path = public, pg_temp AS $$
 WITH lexemes AS (SELECT unnest(tsvector_to_array(to_tsvector('english', coalesce(q,'')))) AS word),
 query AS (SELECT to_tsquery('english', string_agg(quote_literal(word) || ':*',' & ')) AS tsq FROM lexemes)
 SELECT a.id,a.title,a.slug,CASE WHEN to_tsvector('english',a.title) @@ query.tsq THEN 'title' ELSE 'body' END,
 ts_rank(a.search_vector,query.tsq),
 ts_headline('english',a.title,query.tsq,'StartSel=<mark>, StopSel=</mark>, HighlightAll=true'),
 ts_headline('english',a.body,query.tsq,'StartSel=<mark>, StopSel=</mark>, MaxWords=18, MinWords=8, MaxFragments=1')
 FROM public.kb_articles a CROSS JOIN query WHERE length(trim(coalesce(q,'')))>0 AND a.search_vector @@ query.tsq
 ORDER BY (to_tsvector('english',a.title) @@ query.tsq) DESC,ts_rank(a.search_vector,query.tsq) DESC,a.title LIMIT 50;
$$;
REVOKE EXECUTE ON FUNCTION public.search_kb(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_kb(text) TO authenticated;
CREATE POLICY kb_images_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id='kb-images');
CREATE POLICY kb_images_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='kb-images' AND public.is_super_admin(auth.uid()));
CREATE POLICY kb_images_update ON storage.objects FOR UPDATE TO authenticated USING (bucket_id='kb-images' AND public.is_super_admin(auth.uid())) WITH CHECK (bucket_id='kb-images' AND public.is_super_admin(auth.uid()));
CREATE POLICY kb_images_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id='kb-images' AND public.is_super_admin(auth.uid()));
INSERT INTO public.kb_categories(name,sort_order) VALUES ('Dashboard',1),('Tasks & Checklists',2),('Logs',3),('Schedule',4),('Chat',5),('Time Tracking & Timecard',6),('Inventory',7),('Hiring',8),('Reporting',9),('Users & Settings',10),('Theo',11);