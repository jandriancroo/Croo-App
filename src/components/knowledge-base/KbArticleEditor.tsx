import { useDeferredValue, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, ImagePlus } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { supabase } from '@/integrations/supabase/client';
import { kbSlug, validateKbImage, saveKbArticle, type KbDraft, type KbCategory, type KbTag } from '@/lib/knowledgeBase';
import {
  KB_IMAGE_DEFAULTS,
  formatKbImageTitle,
  insertKbImageBlock,
  kbImageLineAt,
  moveKbImageLine,
  setKbImageOptions,
  type KbImageAlign,
  type KbImageSize,
} from '@/lib/kbImageLayout';
import { KbArticleBody, type KbImageDropPayload } from './KbArticleBody';
import { KbImageToolbar } from './KbImageToolbar';

interface LayoutSnapshot {
  body: string;
  selectedOffset: number | null;
}

interface UploadRequest {
  file: File;
  offset: number;
}

function textareaDropOffset(textarea: HTMLTextAreaElement, clientX: number, clientY: number): number {
  const fallback = textarea.selectionStart;
  const mirror = document.createElement('div');
  try {
    const computed = getComputedStyle(textarea);
    const bounds = textarea.getBoundingClientRect();
    mirror.style.position = 'fixed';
    mirror.style.left = '-10000px';
    mirror.style.top = '0';
    mirror.style.visibility = 'hidden';
    mirror.style.pointerEvents = 'none';
    mirror.style.boxSizing = 'border-box';
    mirror.style.width = `${textarea.clientWidth}px`;
    mirror.style.padding = computed.padding;
    mirror.style.border = computed.border;
    mirror.style.font = computed.font;
    mirror.style.lineHeight = computed.lineHeight;
    mirror.style.letterSpacing = computed.letterSpacing;
    mirror.style.whiteSpace = 'pre-wrap';
    mirror.style.wordBreak = 'break-word';
    const lines = textarea.value.split('\n');
    const lineNodes = lines.map(line => {
      const node = document.createElement('div');
      node.textContent = line || ' ';
      mirror.appendChild(node);
      return node;
    });
    document.body.appendChild(mirror);
    const x = clientX - bounds.left + textarea.scrollLeft;
    const y = clientY - bounds.top + textarea.scrollTop;
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestLine = -1;
    lineNodes.forEach((node, index) => {
      const rect = node.getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
      const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
      const distance = dx * dx + dy * dy;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestLine = index;
      }
    });
    if (bestLine < 0) return fallback;
    return lines.slice(0, bestLine).reduce((offset, line) => offset + line.length + 1, 0);
  } catch {
    return fallback;
  } finally {
    mirror.remove();
  }
}

export function KbArticleEditor({ initial, categories, tags, userId, onClose }: { initial: KbDraft; categories: KbCategory[]; tags: KbTag[]; userId: string; onClose: () => void }) {
  const [draft, setDraft] = useState(initial);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const deferredBody = useDeferredValue(draft.body);
  const [slugEdited, setSlugEdited] = useState(!initial.isNew);
  const [tagName, setTagName] = useState('');
  const [uploading, setUploading] = useState(false);
  const [editorMode, setEditorMode] = useState<'write' | 'preview'>('write');
  const [phoneWidth, setPhoneWidth] = useState(false);
  const [selectedOffset, setSelectedOffset] = useState<number | null>(null);
  const [layoutHistory, setLayoutHistory] = useState<LayoutSnapshot[]>([]);
  const bodyRef = useRef<HTMLTextAreaElement>(null), fileRef = useRef<HTMLInputElement>(null);
  const uploadQueue = useRef<UploadRequest[]>([]);
  const processingUploads = useRef(false);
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

  const commitLayout = (nextBody: string, nextSelected = selectedOffset) => {
    const oldBody = draftRef.current.body;
    if (nextBody === oldBody) {
      setSelectedOffset(nextSelected);
      return;
    }
    setLayoutHistory(old => [...old.slice(-19), { body: oldBody, selectedOffset }]);
    const nextDraft = { ...draftRef.current, body: nextBody };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    setSelectedOffset(nextSelected);
  };

  const processUploads = async () => {
    if (processingUploads.current) return;
    processingUploads.current = true;
    while (uploadQueue.current.length) {
      const request = uploadQueue.current.shift()!;
      try {
        const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[request.file.type];
        const path = `${draftRef.current.id}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from('kb-images').upload(path, request.file, { contentType: request.file.type, upsert: false });
        if (error) throw error;
        const markdown = `![Screenshot](kb-images:${path} "${formatKbImageTitle(KB_IMAGE_DEFAULTS)}")`;
        const oldBody = draftRef.current.body;
        const nextBody = insertKbImageBlock(oldBody, request.offset, markdown);
        commitLayout(nextBody, null);
        const change = nextBody.length - oldBody.length;
        for (const queued of uploadQueue.current) if (queued.offset >= request.offset) queued.offset += change;
        const caret = insertKbImageBlock(oldBody, request.offset, markdown).length - (oldBody.length - request.offset);
        requestAnimationFrame(() => { bodyRef.current?.focus(); bodyRef.current?.setSelectionRange(caret, caret); });
      } catch {
        toast.error('Screenshot upload failed. Please try again.');
      }
    }
    processingUploads.current = false;
    setUploading(false);
    if (fileRef.current) fileRef.current.value = '';
  };

  const upload = async (file: File | undefined, requestedOffset?: number) => {
    if (!file || save.isPending) return;
    const problem = validateKbImage(file);
    if (problem) { toast.error(problem); return; }
    const offset = requestedOffset ?? bodyRef.current?.selectionStart ?? draftRef.current.body.length;
    uploadQueue.current.push({ file, offset });
    setUploading(true);
    await processUploads();
  };

  const busy = save.isPending || uploading || createTag.isPending;
  const toggle = (key: 'categoryIds' | 'tagIds', id: string) => setDraft(old => ({ ...old, [key]: old[key].includes(id) ? old[key].filter(x => x !== id) : [...old[key], id] }));
  const currentImage = selectedOffset === null ? null : kbImageLineAt(draft.body, selectedOffset);
  const selectAtCaret = (textarea: HTMLTextAreaElement) => {
    const image = kbImageLineAt(draftRef.current.body, textarea.selectionStart);
    setSelectedOffset(image?.offset ?? null);
  };
  const selectFromPreview = (lineStart: number) => {
    const image = kbImageLineAt(draftRef.current.body, lineStart);
    setSelectedOffset(image?.offset ?? null);
  };
  const patchImage = (patch: { size?: KbImageSize; align?: KbImageAlign }) => {
    if (!currentImage) return;
    commitLayout(setKbImageOptions(draft.body, currentImage.lineStart, patch), currentImage.offset);
  };
  const moveImage = (direction: 'up' | 'down') => {
    if (!currentImage) return;
    const next = moveKbImageLine(draft.body, currentImage.lineStart, direction);
    const movedOffset = next.indexOf(currentImage.match[0]);
    commitLayout(next, movedOffset >= 0 ? movedOffset : null);
  };
  const undoLayout = () => {
    const snapshot = layoutHistory.at(-1);
    if (!snapshot) return;
    const nextDraft = { ...draftRef.current, body: snapshot.body };
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    setSelectedOffset(snapshot.selectedOffset);
    setLayoutHistory(old => old.slice(0, -1));
  };
  const previewDrop = (offset: number, payload: KbImageDropPayload) => {
    if (payload.file) {
      void upload(payload.file, offset);
      return;
    }
    if (payload.imageOffset === undefined) return;
    const image = kbImageLineAt(draftRef.current.body, payload.imageOffset);
    if (!image) return;
    const next = moveKbImageLine(draftRef.current.body, image.lineStart, { offset });
    const movedOffset = next.indexOf(image.match[0]);
    commitLayout(next, movedOffset >= 0 ? movedOffset : null);
  };
  const textareaDragOver = (event: DragEvent<HTMLTextAreaElement>) => {
    if (!Array.from(event.dataTransfer.types || []).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const textareaDrop = (event: DragEvent<HTMLTextAreaElement>) => {
    if (!Array.from(event.dataTransfer.types || []).includes('Files')) return;
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (!file) return;
    const offset = textareaDropOffset(event.currentTarget, event.clientX, event.clientY);
    void upload(file, offset);
  };

  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}><DialogContent className="flex max-h-[90dvh] max-w-6xl flex-col gap-0 overflow-hidden p-0">
    <DialogHeader className="shrink-0 border-b p-5"><DialogTitle>{initial.isNew ? 'New article' : 'Edit article'}</DialogTitle><DialogDescription>Write a guide for the whole CrooHQ team. Drafts are visible only to the super admin.</DialogDescription></DialogHeader>
    <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
      <div className="space-y-2"><Label htmlFor="kb-title">Title</Label><Input id="kb-title" className="h-12 text-base" value={draft.title} disabled={busy} onChange={e => { const title = e.target.value; setDraft(old => ({ ...old, title, ...(!slugEdited ? { slug: kbSlug(title) } : {}) })); }} /></div>
      <div className="space-y-2"><Label htmlFor="kb-slug">Slug</Label><Input id="kb-slug" className="h-12 text-base" value={draft.slug} disabled={busy} onChange={e => { setSlugEdited(true); setDraft(old => ({ ...old, slug: e.target.value })); }} /></div>
      <div className="lg:hidden">
        <SegmentedControl fullWidth className="h-11" itemClassName="min-h-11" aria-label="Editor view" value={editorMode} onValueChange={(value: 'write' | 'preview') => setEditorMode(value)} options={[{ value: 'write', label: 'Write' }, { value: 'preview', label: 'Preview' }]} />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className={`${editorMode === 'write' ? 'block' : 'hidden'} space-y-2 lg:block`}>
          <div className="flex flex-wrap items-center justify-between gap-2"><Label htmlFor="kb-body">Article body (Markdown)</Label><Button variant="outline" className="min-h-11" disabled={busy} onClick={() => fileRef.current?.click()}>{uploading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ImagePlus className="mr-2 h-4 w-4" />}Insert screenshot</Button></div>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" aria-label="Upload screenshot" onChange={e => void upload(e.target.files?.[0])} />
          {currentImage && <KbImageToolbar options={currentImage.options} canUndo={layoutHistory.length > 0} disabled={busy} onSize={size => patchImage({ size })} onAlign={align => patchImage({ align })} onMove={moveImage} onUndo={undoLayout} />}
          <Textarea
            id="kb-body"
            ref={bodyRef}
            className="min-h-64 text-base"
            value={draft.body}
            disabled={busy}
            onChange={e => { setSelectedOffset(null); setDraft(old => ({ ...old, body: e.target.value })); }}
            onSelect={e => selectAtCaret(e.currentTarget)}
            onKeyUp={e => selectAtCaret(e.currentTarget)}
            onClick={e => selectAtCaret(e.currentTarget)}
            onDragOver={textareaDragOver}
            onDrop={textareaDrop}
          />
          <p className="text-xs text-muted-foreground">PNG, JPEG or WebP · Up to 5 MB · Private screenshots · Drop a file at any line</p>
        </div>
        <div className={`${editorMode === 'preview' ? 'block' : 'hidden'} space-y-2 lg:block`}>
          <div className="flex min-h-11 flex-wrap items-center justify-between gap-2"><Label>Live preview</Label><Label htmlFor="kb-phone-width" className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-normal"><Switch id="kb-phone-width" small checked={phoneWidth} onCheckedChange={setPhoneWidth} />Phone width</Label></div>
          <div className="min-h-64 overflow-auto rounded-lg border bg-background p-4">
            <div className={phoneWidth ? 'mx-auto w-[390px] max-w-full' : 'w-full'}>
              <KbArticleBody body={deferredBody} editable selectedOffset={selectedOffset} onSelectImage={selectFromPreview} onDropAt={previewDrop} />
            </div>
          </div>
        </div>
      </div>
      <fieldset disabled={busy}><legend className="mb-2 text-sm font-medium">Categories</legend><div className="grid gap-1 sm:grid-cols-2">{categories.map(category => <label key={category.id} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3"><Checkbox checked={draft.categoryIds.includes(category.id)} onCheckedChange={() => toggle('categoryIds', category.id)} />{category.name}</label>)}</div></fieldset>
      <fieldset disabled={busy}><legend className="mb-2 text-sm font-medium">Tags</legend><div className="flex flex-wrap gap-2">{tags.map(tag => <label key={tag.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-3"><Checkbox checked={draft.tagIds.includes(tag.id)} onCheckedChange={() => toggle('tagIds', tag.id)} />{tag.name}</label>)}</div><div className="mt-3 flex gap-2"><Input aria-label="New tag name" className="h-12 text-base" placeholder="New tag" value={tagName} onChange={e => setTagName(e.target.value)} /><Button variant="outline" className="min-h-12" disabled={busy || !tagName.trim()} onClick={() => createTag.mutate()}>Add tag</Button></div></fieldset>
      <div className="space-y-2"><Label htmlFor="kb-status">Status</Label><Select value={draft.status} disabled={busy} onValueChange={(status: KbDraft['status']) => setDraft(old => ({ ...old, status }))}><SelectTrigger id="kb-status" className="h-12"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="draft">Draft</SelectItem><SelectItem value="published">Published</SelectItem></SelectContent></Select></div>
    </div>
    <DialogFooter className="shrink-0 border-t bg-background p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"><Button variant="outline" className="min-h-11" disabled={busy} onClick={onClose}>Cancel</Button><Button className="min-h-11" disabled={busy || !draft.title.trim() || !draft.slug.trim()} onClick={() => save.mutate()}>{save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save</Button></DialogFooter>
  </DialogContent></Dialog>;
}
