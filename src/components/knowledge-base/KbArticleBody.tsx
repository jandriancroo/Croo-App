import { useMemo, useState } from 'react';
import type { DragEvent, KeyboardEvent, MouseEvent } from 'react';
import type { PluggableList } from 'unified';
import { useQuery } from '@tanstack/react-query';
import { AiMarkdownRenderer } from '@/components/ai/AiMarkdownRenderer';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { kbImagePaths } from '@/lib/knowledgeBase';
import { kbImageLineAt, rehypeKbImages } from '@/lib/kbImageLayout';
import './kbImages.css';

const KB_IMAGE_DRAG_TYPE = 'application/x-kb-image-offset';

export interface KbImageDropPayload {
  file?: File;
  imageOffset?: number;
}

interface KbArticleBodyProps {
  body: string;
  editable?: boolean;
  selectedOffset?: number | null;
  onSelectImage?: (lineStart: number) => void;
  onDropAt?: (offset: number, payload: KbImageDropPayload) => void;
}

export function KbArticleBody({ body, editable = false, selectedOffset = null, onSelectImage, onDropAt }: KbArticleBodyProps) {
  const [fullImage, setFullImage] = useState<{ src: string; alt: string } | null>(null);
  const [dropIndicator, setDropIndicator] = useState<number | null>(null);
  const imagePaths = useMemo(() => kbImagePaths(body).sort(), [body]);
  const imagePathsKey = imagePaths.join();
  const images = useQuery({
    queryKey: ['kb-images', imagePathsKey], staleTime: 50 * 60 * 1000, refetchInterval: 50 * 60 * 1000,
    queryFn: async () => {
      if (!imagePaths.length) return {} as Record<string, string>;
      const { data, error } = await supabase.storage.from('kb-images').createSignedUrls(imagePaths, 3600);
      if (error) throw error;
      return Object.fromEntries(data.filter(x => !x.error && x.signedUrl).map(x => [x.path!, x.signedUrl]));
    },
  });
  const markdownOptions = useMemo(() => ({
    rehypePlugins: [[rehypeKbImages, {
      urls: images.data || {},
      pending: images.isPending,
      editable,
      selectedOffset,
    }]] as PluggableList,
  }), [editable, images.data, images.isPending, selectedOffset]);

  const prepareImage = (img: HTMLImageElement) => {
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', `Open ${img.alt || 'screenshot'} full size`);
    const block = img.closest('.kb-block');
    if (!block || !img.naturalWidth || !img.naturalHeight) return;
    if (img.naturalHeight / img.naturalWidth >= 1.5) block.setAttribute('data-tall', '');
    else block.removeAttribute('data-tall');
    if (block instanceof HTMLElement && block.parentElement?.classList.contains('kb-row')) {
      block.style.setProperty('--kb-ar', String(img.naturalWidth / img.naturalHeight));
    }
  };
  const openImage = (target: EventTarget | null) => {
    if (!(target instanceof HTMLImageElement)) return;
    if (editable) {
      const rawOffset = target.getAttribute('data-kb-offset');
      const offset = rawOffset === null ? Number.NaN : Number(rawOffset);
      const image = Number.isFinite(offset) ? kbImageLineAt(body, offset) : null;
      if (image) onSelectImage?.(image.lineStart);
      return;
    }
    setFullImage({ src: target.src, alt: target.alt || 'Screenshot' });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      if (event.target instanceof HTMLImageElement) event.preventDefault();
      openImage(event.target);
    }
  };
  const canDrop = (event: DragEvent<HTMLDivElement>) => {
    const types = Array.from(event.dataTransfer.types || []);
    return types.includes('Files') || types.includes(KB_IMAGE_DRAG_TYPE);
  };
  const dropSlot = (event: DragEvent<HTMLDivElement>) => {
    const wrapper = event.currentTarget;
    const wrapperRect = wrapper.getBoundingClientRect();
    const blocks = Array.from(wrapper.children).filter(child => child.hasAttribute('data-kb-start'));
    for (const block of blocks) {
      const rect = block.getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) {
        return { offset: Number(block.getAttribute('data-kb-start')), top: rect.top - wrapperRect.top };
      }
    }
    const last = blocks.at(-1);
    const top = last ? last.getBoundingClientRect().bottom - wrapperRect.top : 0;
    return { offset: body.length, top };
  };
  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!editable || !onDropAt || !canDrop(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = event.dataTransfer.types.includes('Files') ? 'copy' : 'move';
    setDropIndicator(dropSlot(event).top);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!editable || !onDropAt || !canDrop(event)) return;
    event.preventDefault();
    const slot = dropSlot(event);
    setDropIndicator(null);
    const file = event.dataTransfer.files?.[0];
    const rawOffset = event.dataTransfer.getData(KB_IMAGE_DRAG_TYPE);
    const draggedOffset = rawOffset === '' ? Number.NaN : Number(rawOffset);
    if (file) onDropAt(slot.offset, { file });
    else if (Number.isFinite(draggedOffset)) onDropAt(slot.offset, { imageOffset: draggedOffset });
  };
  const onDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (!editable || !(event.target instanceof HTMLImageElement)) return;
    const offset = event.target.getAttribute('data-kb-offset');
    if (offset === null) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData(KB_IMAGE_DRAG_TYPE, offset);
  };

  return <>
    {images.isError && <p className="text-sm text-muted-foreground">Screenshots could not load. Reopen this article to try again.</p>}
    <div
      className="kb-article break-words [&_img]:max-w-full [&_img]:rounded-lg [&_img]:cursor-zoom-in [&_img]:my-4"
      onClick={(event: MouseEvent<HTMLDivElement>) => openImage(event.target)}
      onKeyDown={onKeyDown}
      onLoadCapture={event => { if (event.target instanceof HTMLImageElement) prepareImage(event.target); }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropIndicator(null); }}
      onDrop={onDrop}
      ref={node => { node?.querySelectorAll('img').forEach(img => { prepareImage(img); if (img.complete) prepareImage(img); }); }}
    >
      <AiMarkdownRenderer content={body} markdownOptions={markdownOptions} />
      {dropIndicator !== null && <div className="kb-drop-line" style={{ top: dropIndicator }} data-testid="kb-drop-line" />}
    </div>
    <Dialog open={!!fullImage} onOpenChange={open => { if (!open) setFullImage(null); }}><DialogContent className="max-w-5xl max-h-[90dvh] overflow-auto"><DialogHeader><DialogTitle>{fullImage?.alt}</DialogTitle></DialogHeader>{fullImage && <img src={fullImage.src} alt={fullImage.alt} className="max-w-full rounded-lg" />}</DialogContent></Dialog>
  </>;
}
