import { Megaphone } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import type { FeedPost } from '@/hooks/useAnnouncementFeed';

const COLORS = ['bg-primary text-primary-foreground', 'bg-accent text-accent-foreground', 'bg-foreground text-background'];

/** Pinned posts as a row of tiles. The posts stay in the feed below; a tap jumps to the post. */
export function PinnedTiles({ posts, onSelect }: { posts: FeedPost[]; onSelect: (postId: string) => void }) {
  if (!posts.length) return null;
  return (
    <section aria-label="Pinned posts" className="space-y-1.5">
      <span className="block px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">Pinned</span>
      <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
        {posts.map((p, i) => {
          const photo = p.media.find((m) => m.type === 'image')?.url;
          const title = p.subject || p.body.split('\n')[0] || 'Pinned post';
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelect(p.id)}
              className={`relative flex h-24 w-32 shrink-0 flex-col justify-between overflow-hidden rounded-[22px] p-3 text-left shadow-sm ${photo ? 'bg-muted text-white' : COLORS[i % COLORS.length]}`}
            >
              {photo ? (
                <>
                  <img src={photo} alt="" className="absolute inset-0 h-full w-full object-cover" />
                  <span aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/80 to-black/10" />
                  <span aria-hidden />
                </>
              ) : (
                <Megaphone className="h-6 w-6" strokeWidth={1.8} />
              )}
              <span className="relative min-w-0">
                <span className="line-clamp-2 text-xs font-semibold leading-tight">{title}</span>
                <span className="block text-[10px] opacity-80">{formatDistanceToNowStrict(new Date(p.created_at), { addSuffix: true })}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
