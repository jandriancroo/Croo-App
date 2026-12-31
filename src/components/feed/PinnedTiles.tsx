import { Megaphone } from 'lucide-react';
import { formatDistanceToNowStrict } from 'date-fns';
import { ScrollRow } from './ScrollRow';
import type { FeedPost } from '@/hooks/useAnnouncementFeed';

const COLORS = ['bg-primary text-primary-foreground', 'bg-accent text-accent-foreground', 'bg-foreground text-background'];

/** Pinned posts as a row of tiles. The posts stay in the feed below; a tap jumps to the post. */
export function PinnedTiles({ posts, onSelect, tagFor }: { posts: FeedPost[]; onSelect: (postId: string) => void; tagFor?: (ids: (string | undefined)[]) => string | null }) {
  if (!posts.length) return null;
  return (
    <section aria-label="Pinned posts" className="space-y-1.5">
      <span className="block px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">Pinned</span>
      <ScrollRow>
        {posts.map((p, i) => {
          const photo = p.media.find((m) => m.type === 'image')?.url;
          const title = p.subject || p.body.split('\n')[0] || 'Pinned post';
          const tag = tagFor?.(p.store_ids ?? []);
          const name = p.author?.nickname || p.author?.full_name || '';
          return (
            <div key={p.id} className="relative shrink-0 pb-2 pr-2">
            <button
              type="button"
              onClick={() => onSelect(p.id)}
              className={`relative flex h-24 w-32 flex-col justify-between overflow-hidden rounded-[22px] p-3 text-left shadow-sm ${photo ? 'bg-muted text-white' : COLORS[i % COLORS.length]}`}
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
                <span className="block truncate text-[10px] opacity-80">{tag ?? formatDistanceToNowStrict(new Date(p.created_at), { addSuffix: true })}</span>
              </span>
            </button>
              {/* Who posted it: sits over the tile's corner, half outside. */}
              {p.author && (
                <span title={name} className="pointer-events-none absolute bottom-0 right-0 grid h-8 w-8 place-items-center overflow-hidden rounded-full border-2 border-background bg-muted text-xs font-semibold text-foreground shadow">
                  {p.author.profile_photo_url
                    ? <img src={p.author.profile_photo_url} alt={name} className="h-full w-full object-cover" />
                    : <span aria-label={name}>{name.charAt(0).toUpperCase()}</span>}
                </span>
              )}
            </div>
          );
        })}
      </ScrollRow>
    </section>
  );
}
