import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { KB_IMAGE_RE } from '@/lib/kbImageLayout';

export type KbArticle = Database['public']['Tables']['kb_articles']['Row'];
export type KbCategory = Database['public']['Tables']['kb_categories']['Row'];
export type KbTag = Database['public']['Tables']['kb_tags']['Row'];
export type KbSearchResult = Database['public']['Functions']['search_kb']['Returns'][number];
export type KbDraft = Pick<KbArticle, 'id' | 'title' | 'slug' | 'body' | 'status'> & { categoryIds: string[]; tagIds: string[]; isNew: boolean };
export const KB_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export function validateKbImage(file: Pick<File, 'size' | 'type'>): string | null {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) return 'Choose a PNG, JPEG or WebP screenshot.';
  if (file.size > KB_IMAGE_MAX_BYTES) return 'Screenshots must be 5 MB or smaller.';
  return null;
}
export function kbSlug(title: string) { return title.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
export function romanNumeral(position: number): string {
  let remaining = position, result = '';
  for (const [value, symbol] of [[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']] as const) {
    while (remaining >= value) { result += symbol; remaining -= value; }
  }
  return result;
}
// Only exact mark delimiters have meaning. Everything else stays escaped React text.
export function highlightSegments(text: string): { text: string; marked: boolean }[] {
  let marked = false;
  return text.split(/(<mark>|<\/mark>)/g).flatMap(part => {
    if (part === '<mark>') { marked = true; return []; }
    if (part === '</mark>') { marked = false; return []; }
    return part ? [{ text: part, marked }] : [];
  });
}
export function kbImagePaths(markdown: string): string[] {
  return [...new Set(Array.from(markdown.matchAll(new RegExp(KB_IMAGE_RE.source, 'g')), match => match[2]))];
}
export async function fetchKbIndex() {
  const [categories, articles, tags, categoryLinks, tagLinks] = await Promise.all([
    supabase.from('kb_categories').select('*').order('sort_order').order('name'),
    supabase.from('kb_articles').select('*').order('title'),
    supabase.from('kb_tags').select('*').order('name'),
    supabase.from('kb_article_categories').select('*'),
    supabase.from('kb_article_tags').select('*'),
  ]);
  for (const result of [categories, articles, tags, categoryLinks, tagLinks]) if (result.error) throw result.error;
  return { categories: categories.data!, articles: articles.data!, tags: tags.data!, categoryLinks: categoryLinks.data!, tagLinks: tagLinks.data! };
}
export async function searchKb(q: string) {
  const { data, error } = await supabase.rpc('search_kb', { q });
  if (error) throw error;
  return data;
}
export async function saveKbArticle(draft: KbDraft, userId: string) {
  if (!draft.title.trim() || !draft.slug.trim()) throw new Error('Title and slug are required.');
  const payload = { title: draft.title.trim(), slug: draft.slug.trim(), body: draft.body, updated_by: userId };
  // New articles stay draft until their relationships are saved. A retry uses the same id.
  const article = draft.isNew
    ? await supabase.from('kb_articles').upsert({ id: draft.id, ...payload, created_by: userId, status: 'draft' }, { onConflict: 'id' })
    : await supabase.from('kb_articles').update(payload).eq('id', draft.id);
  if (article.error) throw article.error;
  const categoryLinks = draft.categoryIds.map(category_id => ({ article_id: draft.id, category_id }));
  const tagLinks = draft.tagIds.map(tag_id => ({ article_id: draft.id, tag_id }));
  // Add before removing: a failed request cannot wipe all existing relationships.
  if (categoryLinks.length) { const r = await supabase.from('kb_article_categories').upsert(categoryLinks); if (r.error) throw r.error; }
  if (tagLinks.length) { const r = await supabase.from('kb_article_tags').upsert(tagLinks); if (r.error) throw r.error; }
  const current = await Promise.all([
    supabase.from('kb_article_categories').select('category_id').eq('article_id', draft.id),
    supabase.from('kb_article_tags').select('tag_id').eq('article_id', draft.id),
  ]);
  for (const r of current) if (r.error) throw r.error;
  const removeCategories = current[0].data!.map(x => x.category_id).filter(id => !draft.categoryIds.includes(id));
  const removeTags = current[1].data!.map(x => x.tag_id).filter(id => !draft.tagIds.includes(id));
  if (removeCategories.length) { const r = await supabase.from('kb_article_categories').delete().eq('article_id', draft.id).in('category_id', removeCategories); if (r.error) throw r.error; }
  if (removeTags.length) { const r = await supabase.from('kb_article_tags').delete().eq('article_id', draft.id).in('tag_id', removeTags); if (r.error) throw r.error; }
  const final = await supabase.from('kb_articles').update({ status: draft.status }).eq('id', draft.id).select().single();
  if (final.error) throw final.error;
  return final.data;
}
