import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AiMarkdownRenderer } from '@/components/ai/AiMarkdownRenderer';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import { kbImagePaths } from '@/lib/knowledgeBase';

export function KbArticleBody({ body }: { body: string }) {
  const [fullImage, setFullImage] = useState<{ src: string; alt: string } | null>(null);
  const images = useQuery({
    queryKey: ['kb-images', body], staleTime: 50 * 60 * 1000, refetchInterval: 50 * 60 * 1000,
    queryFn: async () => {
      const paths = kbImagePaths(body);
      if (!paths.length) return {} as Record<string, string>;
      const { data, error } = await supabase.storage.from('kb-images').createSignedUrls(paths, 3600);
      if (error) throw error;
      return Object.fromEntries(data.filter(x => !x.error && x.signedUrl).map(x => [x.path!, x.signedUrl]));
    },
  });
  const content = body.replace(/!\[([^\]]*)\]\(kb-images:([^\s)]+)\)/g, (_, alt, path) => images.data?.[path] ? `![${alt}](${images.data[path]})` : `*${alt || 'Screenshot'} (${images.isPending ? 'loading screenshot' : 'screenshot unavailable'})*`);
  const openImage = (target: EventTarget | null) => {
    if (target instanceof HTMLImageElement) setFullImage({ src: target.src, alt: target.alt || 'Screenshot' });
  };
  return <>
    {images.isError && <p className="text-sm text-muted-foreground">Screenshots could not load. Reopen this article to try again.</p>}
    <div className="break-words [&_img]:max-w-full [&_img]:rounded-lg [&_img]:cursor-zoom-in [&_img]:my-4" onClick={e => openImage(e.target)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { if (e.target instanceof HTMLImageElement) e.preventDefault(); openImage(e.target); } }} ref={node => { node?.querySelectorAll('img').forEach(img => { img.tabIndex = 0; img.setAttribute('role', 'button'); img.setAttribute('aria-label', `Open ${img.alt || 'screenshot'} full size`); }); }}>
      <AiMarkdownRenderer content={content} />
    </div>
    <Dialog open={!!fullImage} onOpenChange={open => { if (!open) setFullImage(null); }}><DialogContent className="max-w-5xl max-h-[90dvh] overflow-auto"><DialogHeader><DialogTitle>{fullImage?.alt}</DialogTitle></DialogHeader>{fullImage && <img src={fullImage.src} alt={fullImage.alt} className="max-w-full rounded-lg" />}</DialogContent></Dialog>
  </>;
}
