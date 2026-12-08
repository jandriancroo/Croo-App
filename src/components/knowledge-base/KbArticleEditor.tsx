import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, ImagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { kbSlug, validateKbImage, saveKbArticle, type KbDraft, type KbCategory, type KbTag } from '@/lib/knowledgeBase';

export function KbArticleEditor({ initial, categories, tags, userId, onClose }: { initial: KbDraft; categories: KbCategory[]; tags: KbTag[]; userId: string; onClose: () => void }) {
  const [draft, setDraft] = useState(initial);
  const [slugEdited, setSlugEdited] = useState(!initial.isNew);
  const [tagName, setTagName] = useState('');
  const [uploading, setUploading] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null), fileRef = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['kb'] }); };
  const save = useMutation({ mutationFn: () => saveKbArticle(draft, userId), onSuccess: () => { refresh(); toast.success('Article saved'); onClose(); }, onError: () => { refresh(); toast.error('Could not save. Check the title and unique slug, then try again.'); } });
  const createTag = useMutation({
    mutationFn: async () => {
      const name = tagName.trim();
      if (!name) throw new Error('Enter a tag name');
      const { data, error } = await supabase.from('kb_tags').upsert({ name }, { onConflict: 'name' }).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: tag => { setDraft(old => ({ ...old, tagIds: [...new Set([...old.tagIds, tag.id])] })); setTagName(''); refresh(); },
    onError: () => toast.error('Could not create the tag. Please try again.'),
  });
  const upload = async (file: File | undefined) => {
    if (!file || uploading || save.isPending) return;
    const problem = validateKbImage(file);
    if (problem) { toast.error(problem); return; }
    const start = bodyRef.current?.selectionStart ?? draft.body.length, end = bodyRef.current?.selectionEnd ?? start;
    setUploading(true);
    try {
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[file.type];
      const path = `${draft.id}/${crypto.randomUUID()}.${ext}`;
      const { error } = await supabase.storage.from('kb-images').upload(path, file, { contentType: file.type, upsert: false });
      if (error) throw error;
      const markdown = `\n![Screenshot](kb-images:${path})\n`;
      setDraft(old => ({ ...old, body: old.body.slice(0, start) + markdown + old.body.slice(end) }));
      requestAnimationFrame(() => { bodyRef.current?.focus(); bodyRef.current?.setSelectionRange(start + markdown.length, start + markdown.length); });
    } catch { toast.error('Screenshot upload failed. Please try again.'); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const busy = save.isPending || uploading || createTag.isPending;
  const toggle = (key: 'categoryIds' | 'tagIds', id: string) => setDraft(old => ({ ...old, [key]: old[key].includes(id) ? old[key].filter(x => x !== id) : [...old[key], id] }));
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="flex max-h-[90dvh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
    <DialogHeader className="shrink-0 border-b p-5"><DialogTitle>{initial.isNew ? 'New article' : 'Edit article'}</DialogTitle><DialogDescription>Write a guide for the whole CrooHQ team. Drafts are visible only to the super admin.</DialogDescription></DialogHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
      <div className="space-y-2"><Label htmlFor="kb-title">Title</Label><Input id="kb-title" className="h-12 text-base" value={draft.title} disabled={busy} onChange={e => { const title = e.target.value; setDraft(old => ({ ...old, title, ...(!slugEdited ? { slug: kbSlug(title) } : {}) })); }} /></div>
      <div className="space-y-2"><Label htmlFor="kb-slug">Slug</Label><Input id="kb-slug" className="h-12 text-base" value={draft.slug} disabled={busy} onChange={e => { setSlugEdited(true); setDraft(old => ({ ...old, slug: e.target.value })); }} /></div>
      <div className="space-y-2"><div className="flex flex-wrap items-center justify-between gap-2"><Label htmlFor="kb-body">Article body (Markdown)</Label><Button variant="outline" className="min-h-11" disabled={busy} onClick={() => fileRef.current?.click()}>{uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}Insert screenshot</Button></div><input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label="Upload screenshot" onChange={e => void upload(e.target.files?.[0])} /><Textarea id="kb-body" ref={bodyRef} className="min-h-64 text-base" value={draft.body} disabled={busy} onChange={e => setDraft(old => ({ ...old, body: e.target.value }))} /><p className="text-xs text-muted-foreground">PNG, JPEG or WebP · Up to 5 MB · Private screenshots</p></div>
      <fieldset disabled={busy}><legend className="mb-2 text-sm font-medium">Categories</legend><div className="grid gap-1 sm:grid-cols-2">{categories.map(category => <label key={category.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3"><Checkbox checked={draft.categoryIds.includes(category.id)} onCheckedChange={() => toggle('categoryIds', category.id)} />{category.name}</label>)}</div></fieldset>
      <fieldset disabled={busy}><legend className="mb-2 text-sm font-medium">Tags</legend><div className="flex flex-wrap gap-2">{tags.map(tag => <label key={tag.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3"><Checkbox checked={draft.tagIds.includes(tag.id)} onCheckedChange={() => toggle('tagIds', tag.id)} />{tag.name}</label>)}</div><div className="mt-3 flex gap-2"><Input aria-label="New tag name" className="h-12 text-base" placeholder="New tag" value={tagName} onChange={e => setTagName(e.target.value)} /><Button variant="outline" className="min-h-12" disabled={busy || !tagName.trim()} onClick={() => createTag.mutate()}>Add tag</Button></div></fieldset>
      <div className="space-y-2"><Label htmlFor="kb-status">Status</Label><Select value={draft.status} disabled={busy} onValueChange={(status: KbDraft['status']) => setDraft(old => ({ ...old, status }))}><SelectTrigger id="kb-status" className="h-12"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="draft">Draft</SelectItem><SelectItem value="published">Published</SelectItem></SelectContent></Select></div>
    </div>
    <DialogFooter className="shrink-0 border-t bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"><Button variant="outline" className="min-h-11" disabled={busy} onClick={onClose}>Cancel</Button><Button className="min-h-11" disabled={busy || !draft.title.trim() || !draft.slug.trim()} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button></DialogFooter>
  </DialogContent></Dialog>;
}
