import { StoreTag } from './StoreTag';
import { memo, useState, useEffect, useRef, useCallback } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { MessageCircle, Eye, Megaphone, Paperclip, ThumbsUp, ThumbsDown, MoreVertical, Pin } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import type { FeedPost } from '@/hooks/useAnnouncementFeed';
import { cn } from '@/lib/utils';
import { Dialog, DialogTitle } from "@/components/ui/dialog";
import { AppDialogBody, AppDialogContent, AppDialogFooter, AppDialogHeader } from "@/components/ui/app-dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Textarea } from '@/components/ui/textarea';
import { InlineComments } from './InlineComments';
import { MediaLightbox } from './MediaLightbox';
import { PostActionsPopover } from './PostActionsPopover';


interface PostCardProps {
  post: FeedPost;
  currentUserId: string | null;
  canModerate: boolean;
  
  onOpenSeenBy: (post: FeedPost) => void;
  onToggleReaction: (postId: string, emoji: string, mine: boolean) => void;
  onDelete: (postId: string) => void;
  onTogglePin?: (postId: string, pinned: boolean) => void | Promise<void>;
  onEdit?: (postId: string, body: string) => void | Promise<void>;
  onMarkSeen?: (postId: string) => boolean | Promise<boolean>;
  /** Which store(s) this went to; only set when the viewer has more than one. */
  storeTag?: string | null;
  storeNames?: string[];
}


const BODY_TRUNCATE_CHARS = 320;

function getInitials(name?: string | null) {
  if (!name) return '?';
  return name.split(' ').filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('') || '?';
}

function friendlyFileName(m: { name?: string; url: string }) {
  if (m.name) return decodeURIComponent(m.name);
  try {
    const u = new URL(m.url);
    return decodeURIComponent(u.pathname.split('/').pop() || 'Attachment');
  } catch { return 'Attachment'; }
}

function PostCardImpl({ post, currentUserId, canModerate, onOpenSeenBy, onToggleReaction, onDelete, onTogglePin, onEdit, onMarkSeen, storeTag, storeNames }: PostCardProps) {
  const authorName = post.author?.nickname || post.author?.full_name || 'Unknown';
  const isMine = post.author_id === currentUserId;
  const images = post.media.filter(m => m.type === 'image').slice(0, 4);
  const files = post.media.filter(m => m.type !== 'image');

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const lightboxItems = post.media;
  const [bodyExpanded, setBodyExpanded] = useState(false);
  const bodyNeedsTruncation = post.body.length > BODY_TRUNCATE_CHARS;
  const visibleBody = bodyNeedsTruncation && !bodyExpanded
    ? `${post.body.slice(0, BODY_TRUNCATE_CHARS).trimEnd()}…`
    : post.body;

  // Mark as seen when scrolled into view for ~800ms (once per post per session).
  // Uses a low threshold so tall posts on small viewports still register.
  const rootRef = useRef<HTMLElement | null>(null);
  const markedRef = useRef(false);
  useEffect(() => {
    if (!onMarkSeen || post.seen_by_me || markedRef.current || isMine) return;
    const el = rootRef.current;
    if (!el) return;
    let timer: number | null = null;
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting && !markedRef.current) {
          if (timer == null) {
            timer = window.setTimeout(async () => {
              const recorded = await onMarkSeen(post.id);
              if (recorded) {
                markedRef.current = true;
                io.disconnect();
              }
              timer = null;
            }, 800);
          }
        } else if (timer != null) {
          window.clearTimeout(timer);
          timer = null;
        }
      }
    }, { threshold: 0.15 });
    io.observe(el);
    return () => {
      if (timer != null) window.clearTimeout(timer);
      io.disconnect();
    };
  }, [post.id, post.seen_by_me, isMine, onMarkSeen]);

  // Long-press to open actions popover (mobile-friendly, works on desktop too)
  const canManage = isMine || canModerate;
  const [actionsOpen, setActionsOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [editBody, setEditBody] = useState(post.body);
  const longPressTimer = useRef<number | null>(null);
  const longPressFired = useRef(false);
  const headerRef = useRef<HTMLDivElement>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const hasPhoto = images.length > 0;
  const menuRef = useRef<HTMLButtonElement>(null);

  const clearLongPress = useCallback(() => {
    if (longPressTimer.current != null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  const startLongPress = useCallback(() => {
    if (!canManage) return;
    longPressFired.current = false;
    clearLongPress();
    longPressTimer.current = window.setTimeout(() => {
      longPressFired.current = true;
      setActionsOpen(true);
    }, 500);
  }, [canManage, clearLongPress]);

  const cancelLongPress = useCallback(() => {
    clearLongPress();
  }, [clearLongPress]);

  const handleHeaderContextMenu = (e: React.MouseEvent) => {
    if (!canManage) return;
    e.preventDefault();
    setActionsOpen(true);
  };

  // Header: a dark pill over the photo, or the top row of a text-only card.
  const header = (
    <div
      ref={headerRef}
      className={cn(
        'flex items-center gap-2 select-none',
        hasPhoto ? 'max-w-full rounded-full bg-black/60 py-1 pl-1 pr-2 text-white' : cn('pl-4 pt-4', canManage ? 'pr-12' : 'pr-4'),
        canManage && 'cursor-pointer',
      )}
      onPointerDown={startLongPress}
      onPointerUp={cancelLongPress}
      onPointerLeave={cancelLongPress}
      onPointerCancel={cancelLongPress}
      onContextMenu={handleHeaderContextMenu}
    >
      <Avatar className={cn('shrink-0', hasPhoto ? 'h-7 w-7' : 'h-10 w-10')}>
        <AvatarImage src={post.author?.profile_photo_url ?? undefined} alt={authorName} />
        <AvatarFallback className="bg-primary/15 text-primary text-xs font-semibold">{getInitials(authorName)}</AvatarFallback>
      </Avatar>
      <div className={cn('min-w-0 flex items-baseline gap-2', !hasPhoto && 'flex-1')}>
        <span className="truncate text-sm font-semibold">{authorName}</span>
        <span className={cn('shrink-0 text-xs', hasPhoto ? 'text-white/80' : 'text-muted-foreground')}>
          {formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}
          {post.edited_at && <span className="ml-1">· edited</span>}
        </span>
      </div>
      {post.pinned && <Pin aria-label="Pinned" className="h-3.5 w-3.5 shrink-0 opacity-70" />}
    </div>
  );

  const chips = (storeTag || post.is_announcement || post.badge || post.channel) && (
    <div className={cn('flex flex-wrap items-center gap-1 pl-4 pt-3 min-w-0', canManage && hasPhoto ? 'pr-12' : 'pr-4')}>
      {storeTag && <StoreTag label={storeTag} names={storeNames ?? []} />}
      {post.is_announcement && (
        <span className="inline-flex items-center rounded-full bg-muted px-2 py-1" aria-label="Announcement" title="Announcement"><Megaphone className="h-3.5 w-3.5" /></span>
      )}
      {[post.badge && { key: 'badge', label: post.badge.label, color: post.badge.color }, post.channel && { key: 'channel', label: post.channel.name, color: post.channel.color }].map((c) => c && (
        <span key={c.key} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold uppercase min-w-0">
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.color ?? 'hsl(var(--primary))' }} />
          <span className="truncate">{c.label}</span>
        </span>
      ))}
    </div>
  );

  return (
    <article id={`post-${post.id}`} ref={rootRef} className="rounded-[26px]">
      {/* Photo first: narrower than the card and sitting on top of it, so its corners show. */}
      {hasPhoto && (
        <div className="relative z-10 mx-4 overflow-hidden rounded-[26px] bg-muted shadow-lg md:mx-10">
          <div className={cn('grid gap-0.5', images.length === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
            {images.map((m, i) => {
              const idx = lightboxItems.indexOf(m);
              return (
                <button
                  type="button"
                  key={i}
                  aria-label="Open photo"
                  onClick={() => setLightboxIndex(idx >= 0 ? idx : 0)}
                  className={cn(
                    'relative overflow-hidden bg-muted focus:outline-none focus:ring-2 focus:ring-primary',
                    images.length === 3 && i === 0 && 'row-span-2',
                    images.length === 1 ? 'aspect-video' : 'aspect-square',
                  )}
                >
                  <img src={m.url} alt="" className="w-full h-full object-cover" loading="lazy" />
                </button>
              );
            })}
          </div>
          <div className="absolute left-2 top-2 max-w-[calc(100%-1rem)]">{header}</div>
        </div>
      )}

      <div className={cn('bg-card border border-border rounded-[26px] shadow-sm pb-3', hasPhoto && '-mt-8 pt-8', 'relative')}>
      {/* Three dots: delete, pin, edit. Upright, top right of the text part. */}
      {canManage && (
        <button
          ref={menuRef}
          type="button"
          aria-label="Post options"
          className={cn('absolute right-2 z-[5] h-9 w-9 rounded-full flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground', hasPhoto ? 'top-10' : 'top-4')}
          onClick={() => setActionsOpen((o) => !o)}
        >
          <MoreVertical className="h-5 w-5" />
        </button>
      )}
      {!hasPhoto && header}
      {chips}

      {/* Actions popover (long-press) */}
      {canManage && (
        <PostActionsPopover
          open={actionsOpen}
          onOpenChange={setActionsOpen}
          triggerRef={menuRef}
          canEdit={(isMine || canModerate) && !!onEdit}
          onEdit={() => {
            setEditBody(post.body);
            setEditOpen(true);
          }}
          onDelete={() => setConfirmDeleteOpen(true)}
          pinned={post.pinned}
          onTogglePin={onTogglePin ? () => void onTogglePin(post.id, !post.pinned) : undefined}
        />
      )}

      {/* Edit dialog */}
      {canManage && onEdit && (
        <Dialog open={editOpen} onOpenChange={setEditOpen}>
          <AppDialogContent className="sm:max-w-lg">
            <AppDialogHeader>
              <DialogTitle>Edit post</DialogTitle>
            </AppDialogHeader>
            <AppDialogBody>
            <Textarea
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              rows={6}
              className="resize-none"
            />
            </AppDialogBody>
            <AppDialogFooter>
              <Button variant="ghost" onClick={() => setEditOpen(false)}>Cancel</Button>
              <Button
                onClick={async () => {
                  const trimmed = editBody.trim();
                  if (!trimmed || trimmed === post.body) { setEditOpen(false); return; }
                  await onEdit(post.id, trimmed);
                  setEditOpen(false);
                }}
              >
                Save changes
              </Button>
            </AppDialogFooter>
          </AppDialogContent>
        </Dialog>
      )}

      {/* Confirm delete */}
      {canManage && (
        <AlertDialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
          <AlertDialogContent className="duo-popup">
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this post?</AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently remove the post along with its comments and reactions. This action cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                onClick={() => onDelete(post.id)}
              >
                Delete post
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}


      {/* Body */}
      {(post.subject || post.body) && (
        <div className={cn('pl-4 pt-4 pb-1 break-words', canManage && hasPhoto && !chips ? 'pr-12' : 'pr-4')}>
          {post.is_announcement && post.subject && (
            <div className="mb-2 text-base font-semibold leading-snug text-card-foreground">{post.subject}</div>
          )}
          {post.body && <div className="text-[15px] leading-relaxed text-card-foreground whitespace-pre-wrap">{visibleBody}</div>}
          {bodyNeedsTruncation && (
            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={() => setBodyExpanded((expanded) => !expanded)}
              className="mt-1 h-auto p-0 text-sm font-semibold"
            >
              {bodyExpanded ? 'See less' : 'See more'}
            </Button>
          )}
        </div>
      )}

      {/* File attachments */}
      {files.length > 0 && (
        <div className="px-4 pb-3 flex flex-col gap-1.5">
          {files.map((m, i) => {
            const idx = lightboxItems.indexOf(m);
            return (
              <button
                key={i}
                type="button"
                onClick={() => setLightboxIndex(idx >= 0 ? idx : 0)}
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-muted/40 hover:bg-muted px-3 py-2 text-sm min-w-0 text-left w-full"
              >
                <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{friendlyFileName(m)}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Likes, comments and seen on one line */}
      {(() => {
        const like = post.reactions.find(r => r.emoji === '👍');
        const dislike = post.reactions.find(r => r.emoji === '👎');
        const pill = 'inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium transition-colors bg-muted';
        return (
          <div className={cn('flex flex-wrap items-center gap-2 pl-4 pt-3 text-muted-foreground', canManage && hasPhoto && !chips && !post.body && !post.subject ? 'pr-12' : 'pr-4')}>
            <button type="button" onClick={() => onToggleReaction(post.id, '👍', !!like?.mine)} className={cn(pill, like?.mine && 'bg-primary/15 text-primary')} aria-pressed={!!like?.mine} aria-label="Like">
              <ThumbsUp className="h-3.5 w-3.5" />
              {like?.count ?? 0}
            </button>
            <button type="button" onClick={() => onToggleReaction(post.id, '👎', !!dislike?.mine)} className={cn(pill, dislike?.mine && 'bg-destructive/15 text-destructive')} aria-pressed={!!dislike?.mine} aria-label="Dislike">
              <ThumbsDown className="h-3.5 w-3.5" />
              {dislike?.count ?? 0}
            </button>
            <button type="button" onClick={() => setCommentsOpen((o) => !o)} className={pill} aria-expanded={commentsOpen}>
              <MessageCircle className="h-3.5 w-3.5" />
              {post.comment_count} {post.comment_count === 1 ? 'comment' : 'comments'}
            </button>
            <button type="button" onClick={() => onOpenSeenBy(post)} className="ml-auto inline-flex items-center gap-1.5 text-xs hover:text-foreground">
              <Eye className="h-3.5 w-3.5" />
              {post.seen_count} seen
            </button>
          </div>
        );
      })()}

      {/* Comments open inside the same card */}
      {commentsOpen && (
        <div className="mt-2">
          <InlineComments
            postId={post.id}
            allowComments={post.allow_comments}
            currentUserId={currentUserId}
            canModerate={canModerate || post.author_id === currentUserId}
            initialCount={post.comment_count}
          />
        </div>
      )}
      </div>

      <MediaLightbox
        items={lightboxItems}
        index={lightboxIndex}
        onOpenChange={(o) => { if (!o) setLightboxIndex(null); }}
        onIndexChange={setLightboxIndex}
      />
    </article>
  );
}

export const PostCard = memo(PostCardImpl);
