import { useMemo, useRef, useState } from 'react';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Loader2, Send, MoreHorizontal, ThumbsUp, ThumbsDown, Reply } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { useAnnouncementComments, type FeedComment } from '@/hooks/useAnnouncementFeed';
import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/textarea';
import { ReactionPicker } from '@/components/messages/ReactionPicker';
import { GifPicker } from '@/components/messages/GifPicker';
import { allowedCommentGifs, isAllowedGifUrl } from '@/lib/allowedGif';
import { PostActionsPopover } from './PostActionsPopover';
import { useUserRole } from '@/hooks/useUserRole';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';

interface Props {
  postId: string;
  allowComments: boolean;
  currentUserId: string | null;
  canModerate: boolean;
  initialCount: number;
}

function initials(name?: string | null) {
  if (!name) return '?';
  return name.split(' ').filter(Boolean).slice(0, 2).map(p => p[0]?.toUpperCase() ?? '').join('') || '?';
}

const PREVIEW_ROOTS = 3;

interface ThreadNode {
  comment: FeedComment;
  children: ThreadNode[];
}

function buildThread(comments: FeedComment[]): ThreadNode[] {
  const byId = new Map<string, ThreadNode>();
  const roots: ThreadNode[] = [];
  for (const c of comments) byId.set(c.id, { comment: c, children: [] });
  for (const c of comments) {
    const node = byId.get(c.id);
    if (!node) continue;
    const parent = c.parent_comment_id ? byId.get(c.parent_comment_id) : undefined;
    if (parent) {
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

export function InlineComments({ postId, allowComments, currentUserId, canModerate, initialCount }: Props) {
  const [showAll, setShowAll] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionsId, setActionsId] = useState<string | null>(null);
  const actionsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const { isAdmin } = useUserRole();
  // Post authors also receive canModerate; only the feed's admin source grants comment moderation.
  const canModerateComments = canModerate && isAdmin;

  const { comments, isLoading, addComment, deleteComment, editComment, restoreComment, toggleCommentReaction } = useAnnouncementComments(postId, {
    subscribe: false,
    enabled: initialCount > 0,
  });

  const threads = useMemo(() => buildThread(comments), [comments]);
  const visibleRoots = showAll ? threads : threads.slice(-PREVIEW_ROOTS);
  const hiddenRoots = Math.max(0, threads.length - visibleRoots.length);
  const actionsComment = comments.find(c => c.id === actionsId);

  const handleSaveEdit = async (id: string) => {
    if (!editDraft.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      await editComment(id, editDraft.trim());
      setEditingId(null);
    } catch {
      // The mutation displays the error; keep the draft for retry.
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSend = async () => {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await addComment(body);
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  const handleSendReply = async (parentId: string) => {
    const body = replyDraft.trim();
    if (!body || sendingReply) return;
    setSendingReply(true);
    try {
      await addComment(body, parentId);
      setReplyDraft('');
      setReplyingTo(null);
    } finally {
      setSendingReply(false);
    }
  };

  const handleGifSelect = async (url: string, parentId?: string) => {
    if (!isAllowedGifUrl(url) || (parentId ? sendingReply : sending)) return;
    const setBusy = parentId ? setSendingReply : setSending;
    setBusy(true);
    try {
      await addComment('', parentId, [{ url, type: 'image/gif' }]);
      if (parentId) setReplyingTo(null);
    } catch {
      // The existing comment mutation displays the error.
    } finally {
      setBusy(false);
    }
  };

  const renderNode = (node: ThreadNode, depth: number) => {
    const c = node.comment;
    const name = c.author?.nickname || c.author?.full_name || 'Unknown';
    const isMine = c.author_id === currentUserId;
    const isDeleted = !!c.deleted_at;
    const isReplying = !isDeleted && replyingTo === c.id;
    const isEditing = !isDeleted && editingId === c.id;

    return (
      <div key={c.id} className={cn(depth > 0 && 'ml-8 pl-3 border-l border-border/60')}>
        <div className="flex items-start gap-2">
          <Avatar className="h-7 w-7 shrink-0">
            <AvatarImage src={c.author?.profile_photo_url ?? undefined} />
            <AvatarFallback className="text-[10px] bg-primary/10 text-primary">{initials(name)}</AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <div className={cn('bg-muted rounded-2xl px-3 py-1.5 inline-block max-w-full', isDeleted && 'text-muted-foreground opacity-50', isEditing && 'block')}>
              <div className="text-[11px] font-semibold mb-0.5">{name}</div>
              {isEditing ? (
                <div className="space-y-2">
                  <Textarea autoFocus aria-label="Edit comment" value={editDraft} onChange={e => setEditDraft(e.target.value)} maxLength={4000} rows={3} disabled={savingEdit} />
                  <div className="flex gap-2">
                    <Button size="sm" onClick={() => handleSaveEdit(c.id)} disabled={!editDraft.trim() || savingEdit}>
                      {savingEdit && <Loader2 className="h-3 w-3 animate-spin" />} Save
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditingId(null)} disabled={savingEdit}>Cancel</Button>
                  </div>
                </div>
              ) : <div className="text-sm whitespace-pre-wrap break-words">{c.body}</div>}
              {allowedCommentGifs(c.media).map((gif, index) => (
                <img key={`${gif.url}-${index}`} src={gif.url} alt="GIF" loading="lazy" className="mt-1 rounded-lg max-w-full w-auto max-h-64 object-contain" />
              ))}
            </div>
            <div className="text-[10px] text-muted-foreground mt-0.5 ml-1 flex items-center gap-3 flex-wrap">
              <span className={cn(isDeleted && 'opacity-50')}>
                {formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}
                {isDeleted ? <span className="ml-1">· deleted</span> : c.edited_at && <span className="ml-1">· edited</span>}
              </span>
              {!isDeleted && <>
                <ReactionPicker valueFormat="emoji" onSelect={emoji => toggleCommentReaction(c.id, emoji, !!c.reactions.find(r => r.emoji === emoji)?.mine)} />
                {c.reactions.map(reaction => (
                  <Button key={reaction.emoji} variant="ghost" size="xs"
                    onClick={() => toggleCommentReaction(c.id, reaction.emoji, reaction.mine)}
                    className={cn('h-auto px-1 py-0.5 gap-0.5 text-[10px]', reaction.mine && (reaction.emoji === '👎' ? 'text-destructive font-medium' : 'text-primary font-medium'))}
                    aria-label={reaction.emoji === '👍' ? 'Like' : reaction.emoji === '👎' ? 'Dislike' : `React ${reaction.emoji}`}
                    aria-pressed={reaction.mine}
                  >
                    {reaction.emoji === '👍' ? <ThumbsUp className="h-3 w-3" /> : reaction.emoji === '👎' ? <ThumbsDown className="h-3 w-3" /> : <span>{reaction.emoji}</span>}
                    {reaction.count}
                  </Button>
                ))}
              {allowComments && (
                <Button variant="ghost" size="xs"
                  type="button"
                  onClick={() => {
                    setReplyingTo(isReplying ? null : c.id);
                    setReplyDraft('');
                  }}
                  className="h-auto p-0 gap-0.5"
                  aria-label="Reply"
                >
                  <Reply className="h-3 w-3" />
                </Button>
              )}
              </>}
              {(!isDeleted && (isMine || canModerateComments) || isDeleted && canModerateComments) && (
                <Button variant="ghost" size="icon-sm"
                  onClick={e => { actionsTriggerRef.current = e.currentTarget; setActionsId(actionsId === c.id ? null : c.id); }}
                  className="[&_svg]:size-auto text-muted-foreground"
                  aria-label="Comment options" aria-haspopup="menu" aria-expanded={actionsId === c.id}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              )}
            </div>

            {isReplying && (
              <div className="flex items-center gap-2 mt-2">
                <div className="shrink-0 [&>button]:border-0 [&>button]:shadow-none [&>button]:h-8 [&>button]:w-8 [&>button]:rounded-full [&>button]:hover:bg-muted">
                  <GifPicker onSelect={url => { void handleGifSelect(url, c.id); }} />
                </div>
                <input
                  type="text"
                  autoFocus
                  value={replyDraft}
                  onChange={e => setReplyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSendReply(c.id); }
                    if (e.key === 'Escape') { setReplyingTo(null); setReplyDraft(''); }
                  }}
                  placeholder={`Reply to ${name}...`}
                  maxLength={1000}
                  className="flex-1 min-w-0 h-8 rounded-full bg-muted px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
                />
                <Button size="xs"
                  variant="ghost"
                  onClick={() => handleSendReply(c.id)}
                  disabled={!replyDraft.trim() || sendingReply}
                  className="shrink-0 rounded-full"
                  aria-label="Send reply"
                >
                  {sendingReply ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                </Button>
              </div>
            )}
          </div>
        </div>

        {node.children.length > 0 && (
          <div className="mt-2 space-y-2.5">
            {node.children.map(child => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="border-t border-border/50 px-4 py-3 space-y-2.5" onClick={(e) => e.stopPropagation()}>
      {isLoading && initialCount > 0 && (
        <div className="text-xs text-muted-foreground flex items-center gap-1.5">
          <Loader2 className="h-3 w-3 animate-spin" /> Loading comments…
        </div>
      )}

      {hiddenRoots > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          View {hiddenRoots} earlier {hiddenRoots === 1 ? 'comment' : 'comments'}
        </button>
      )}

      {visibleRoots.map(node => renderNode(node, 0))}

      {allowComments && (
        <div className="flex items-center gap-2 pt-1">
          <div className="shrink-0 [&>button]:border-0 [&>button]:shadow-none [&>button]:h-8 [&>button]:w-8 [&>button]:rounded-full [&>button]:hover:bg-muted">
            <GifPicker onSelect={url => { void handleGifSelect(url); }} />
          </div>
          <input
            id={`comment-input-${postId}`}
            type="text"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
            placeholder="Write a comment..."
            maxLength={1000}
            className="flex-1 min-w-0 h-9 rounded-full bg-muted px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
          <Button size="xs"
            variant="ghost"
            onClick={handleSend}
            disabled={!draft.trim() || sending}
            className="shrink-0 rounded-full"
            aria-label="Send comment"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
      )}
      {actionsComment && (
        <PostActionsPopover open onOpenChange={open => { if (!open) setActionsId(null); }} triggerRef={actionsTriggerRef}
          subject="comment" canEdit={!actionsComment.deleted_at}
          onEdit={() => { setEditingId(actionsComment.id); setEditDraft(actionsComment.body); }}
          onDelete={() => setConfirmDeleteId(actionsComment.id)}
          onRestore={actionsComment.deleted_at && canModerateComments ? () => { restoreComment(actionsComment.id).catch(() => {}); } : undefined}
        />
      )}
      <AlertDialog open={!!confirmDeleteId} onOpenChange={(o) => { if (!o) setConfirmDeleteId(null); }}>
        <AlertDialogContent className="duo-popup">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this comment?</AlertDialogTitle>
            <AlertDialogDescription>
              This will remove the comment from the post. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { if (confirmDeleteId) deleteComment(confirmDeleteId).catch(() => {}); setConfirmDeleteId(null); }}
            >
              Delete comment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
