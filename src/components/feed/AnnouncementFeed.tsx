import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Megaphone, Loader2, Plus, ChevronDown } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useUserRole } from '@/hooks/useUserRole';
import { useAnnouncementFeed, type FeedPost } from '@/hooks/useAnnouncementFeed';
import { useOpenShiftOffers } from '@/hooks/useOpenShiftOffers';
import { useOptionalLocation } from '@/hooks/useLocation';
import { announcementScopeLocations } from '@/lib/announcementLocations';
import { PostCard } from './PostCard';
import { PinnedTiles } from './PinnedTiles';
import { spotlight } from './spotlight';
import { PostComposer } from './PostComposer';

import { SeenByDialog } from './SeenByDialog';
import { ShiftSwapBar } from './ShiftSwapBar';
import { LocationFilter } from './LocationFilter';
import { chatStores, storeNames, storeTag } from '@/lib/chatScope';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

interface AnnouncementFeedProps {
  composerOpen?: boolean;
  /** Open the composer with the announcement switch on. */
  composerAsAnnouncement?: boolean;
  onComposerOpenChange?: (open: boolean) => void;
  focusPostId?: string | null;
  onFocusPostHandled?: () => void;
}

export function AnnouncementFeed({ composerOpen: composerOpenProp, composerAsAnnouncement, onComposerOpenChange, focusPostId, onFocusPostHandled }: AnnouncementFeedProps = {}) {
  const { user } = useAuth();
  const { isAdmin, isOrgAdmin, isManager, isSuperAdmin, isShiftManager } = useUserRole();
  const locationCtx = useOptionalLocation();
  const currentLocation = locationCtx?.currentLocation ?? null;
  const myLocations = locationCtx?.locations;
  // Locations row: admin tier only, capped to their own stores in this org (managers: current store only).
  const composerLocations = useMemo(
    () => announcementScopeLocations(myLocations ?? [], currentLocation, { isAdmin, isOrgAdmin, isSuperAdmin }),
    [myLocations, currentLocation, isAdmin, isOrgAdmin, isSuperAdmin],
  );
  const canAnnounce = isAdmin || isManager || isSuperAdmin;
  const canCreateBadges = isAdmin || isManager || isSuperAdmin;
  const canModerate = isAdmin || isSuperAdmin;

  const [internalComposerOpen, setInternalComposerOpen] = useState(false);
  const composerOpen = composerOpenProp ?? internalComposerOpen;
  const setComposerOpen = (o: boolean) => {
    if (onComposerOpenChange) onComposerOpenChange(o);
    else setInternalComposerOpen(o);
  };
  const [seenByPost, setSeenByPost] = useState<FeedPost | null>(null);
  const [activeBadge, setActiveBadge] = useState<string | 'all'>('all');

  // Location filter: the viewer's stores in the current organization. Page-only; never moves the app's store.
  const stores = useMemo(() => chatStores(myLocations ?? [], currentLocation), [myLocations, currentLocation]);
  const [storeFilter, setStoreFilter] = useState('all');
  const activeStore = stores.some((s) => s.id === storeFilter) ? storeFilter : 'all';
  const storeIds = useMemo(
    () => (stores.length < 2 ? undefined : activeStore === 'all' ? stores.map((s) => s.id) : [activeStore]),
    [stores, activeStore],
  );
  const tagFor = (ids?: (string | undefined)[]) => storeTag(ids ?? [], stores);

  const {
    posts, badges, channels, isLoading, isFetching, toggleReaction, createPost, createBadge, deletePost, updatePost, markSeen,
  } = useAnnouncementFeed('all', activeBadge, storeIds);
  const composerChannels = useMemo(
    () => channels.filter(c => c.audience_type === 'everyone' || isShiftManager),
    [channels, isShiftManager],
  );
  const { offers: openShiftOffers } = useOpenShiftOffers(storeIds);

  // Push deep link: show All, scroll to the post, brief highlight. Missing post = just show the feed.
  useEffect(() => {
    if (focusPostId && activeBadge !== 'all') setActiveBadge('all');
  }, [focusPostId, activeBadge]);
  useEffect(() => {
    if (!focusPostId || activeBadge !== 'all') return;
    const el = document.getElementById(`post-${focusPostId}`);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.classList.add('ring-2', 'ring-primary', 'ring-offset-2', 'ring-offset-background');
      setTimeout(() => el.classList.remove('ring-2', 'ring-primary', 'ring-offset-2', 'ring-offset-background'), 2000);
      onFocusPostHandled?.();
      return;
    }
    // Post not in the list yet. Cached posts can be showing while the refetch is still
    // in flight (the normal case right after a push), so only give up once the load
    // has truly finished — otherwise ?post is cleared before the post ever appears.
    if (!isLoading && !isFetching) onFocusPostHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusPostId, isLoading, isFetching, activeBadge, posts]);

  // Pinned posts get a tile up top and also stay in the feed, in date order, so people can comment.
  const pinnedPosts = useMemo(() => posts.filter(p => p.pinned), [posts]);
  const feedPosts = useMemo(() => [...posts].sort((a, b) => b.created_at.localeCompare(a.created_at)), [posts]);
  const namesByPost = useMemo(() => new Map(posts.map((p) => [p.id, storeNames(p.store_ids ?? [], stores)])), [posts, stores]);
  const jumpToPost = (postId: string) => {
    const el = document.getElementById(`post-${postId}`);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    spotlight(el);
  };

  useEffect(() => {
    // Everyone can post; keep this as a no-op guard in case parent triggers composer when unauthed.
    if (composerOpen && !user) setComposerOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [composerOpen, user]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Feed list */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="px-0 pt-2 pb-3 space-y-3 md:pt-3 md:space-y-3">
          {/* Pinned tiles, then open shifts, then the feed */}
          <LocationFilter stores={stores} value={activeStore} onChange={setStoreFilter} />
          <PinnedTiles posts={pinnedPosts} onSelect={jumpToPost} tagFor={tagFor} />
          <ShiftSwapBar offers={openShiftOffers} tagFor={tagFor} />

          {user && (
            <>
            {/* ACTIVITY label + badge filter row sits above the posts */}
            <div className="duo-activity-row flex items-center justify-between px-1 py-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/85">
                ACTIVITY
              </span>

              {badges.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 px-3 h-8 rounded-full text-sm font-medium whitespace-nowrap transition-colors border"
                      style={
                        activeBadge === 'all'
                          ? { backgroundColor: 'hsl(var(--primary))', color: 'hsl(var(--primary-foreground))', borderColor: 'hsl(var(--primary))' }
                          : (() => {
                              const b = badges.find(x => x.id === activeBadge);
                              const color = b?.color ?? '#3B82F6';
                              return { backgroundColor: color, color: 'white', borderColor: color };
                            })()
                      }
                    >
                      {activeBadge === 'all' ? 'All' : badges.find(b => b.id === activeBadge)?.label ?? 'All'}
                      <ChevronDown className="h-3.5 w-3.5 opacity-80" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[160px]">
                    <DropdownMenuRadioGroup value={activeBadge} onValueChange={(v) => setActiveBadge(v as string | 'all')}>
                      <DropdownMenuRadioItem value="all">All</DropdownMenuRadioItem>
                      {badges.map(b => (
                        <DropdownMenuRadioItem key={b.id} value={b.id}>
                          <span className="flex items-center gap-2">
                            <span
                              className="inline-block h-2 w-2 rounded-full"
                              style={{ backgroundColor: b.color ?? '#3B82F6' }}
                            />
                            {b.label}
                          </span>
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            </>
          )}

          {isLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : posts.length === 0 && openShiftOffers.length === 0 ? (
            <div className="text-center py-16 px-6">
              <div className="inline-flex h-14 w-14 rounded-2xl bg-primary/10 items-center justify-center mb-4">
                <Megaphone className="h-7 w-7 text-primary" />
              </div>
              <h3 className="font-semibold text-lg mb-1">No posts yet</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Share the first update with your team.
              </p>
              <Button onClick={() => setComposerOpen(true)}>
                <Plus className="h-4 w-4 mr-1" /> New post
              </Button>
            </div>
          ) : (
            <>
              {feedPosts.map(p => (
                <PostCard
                  key={p.id}
                  post={p}
                  storeTag={tagFor(p.store_ids)}
                  storeNames={namesByPost.get(p.id)}
                  currentUserId={user?.id ?? null}
                  canModerate={canModerate}
                  onOpenSeenBy={setSeenByPost}
                  onToggleReaction={toggleReaction}
                  onDelete={(id) => deletePost(id)}
                  onTogglePin={(id, pinned) => updatePost({ postId: id, pinned })}
                  onEdit={(id, body) => updatePost({ postId: id, body })}

                  onMarkSeen={markSeen}
                />
              ))}
            </>
          )}
          <div className="h-20" />
        </div>
      </div>

      <PostComposer
        open={composerOpen}
        onOpenChange={setComposerOpen}
        channels={composerChannels}
        badges={badges}
        canAnnounce={canAnnounce}
        canCreateBadges={canCreateBadges}
        onSubmit={createPost}
        startAsAnnouncement={composerAsAnnouncement}
        onCreateBadge={createBadge}
        locationOptions={composerLocations}
        currentLocationId={currentLocation?.id ?? null}
      />


      <SeenByDialog
        post={seenByPost}
        canRemind={canAnnounce}
        onOpenChange={(o) => { if (!o) setSeenByPost(null); }}
      />
    </div>
  );
}
