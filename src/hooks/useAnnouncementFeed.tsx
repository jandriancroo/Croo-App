import { pinStillActive } from '@/lib/pinExpiry';
import { useCallback, useEffect, useState } from 'react';
import { useAppResume } from '@/lib/appResume';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/lib/auth';
import { useLocation as useAppLocation } from '@/hooks/useLocation';
import { toast } from 'sonner';
import { createFeedPost } from '@/lib/feedPosts';
import { useUserRole } from '@/hooks/useUserRole';
import { allowedCommentGifs, isAllowedGifUrl, type CommentGif } from '@/lib/allowedGif';
import { dedupePostsById } from '@/lib/announcementLocations';

/** Ids of posts sent to this store from another store (0149 targets). Empty if the table isn't there yet. */
export async function fetchTargetedPostIds(locationId: string): Promise<string[]> {
  const { data, error } = await (supabase as any)
    .from('announcement_post_locations')
    .select('post_id')
    .eq('location_id', locationId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error || !Array.isArray(data)) return [];
  return Array.from(new Set(data.map((r: any) => r.post_id).filter(Boolean))) as string[];
}

export interface FeedAuthor {
  id: string;
  full_name: string | null;
  nickname: string | null;
  profile_photo_url: string | null;
}

export interface FeedMedia {
  url: string;
  type: 'image' | 'file';
  name?: string;
  mime?: string;
  width?: number;
  height?: number;
}

// --- Private storage URL signing ---
// Legacy attachments point at private buckets via /object/public/ URLs which 404.
// Re-sign them so <img>/<a> tags can load them.
const PRIVATE_BUCKETS = new Set(['message-attachments', 'announcement-media']);
const signedCache = new Map<string, { url: string; exp: number }>();

function parseStorageUrl(url: string): { bucket: string; path: string } | null {
  const m = url.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+?)(\?.*)?$/);
  if (!m) return null;
  return { bucket: m[1], path: decodeURIComponent(m[2]) };
}

async function signMediaUrls(media: FeedMedia[]): Promise<FeedMedia[]> {
  if (!media?.length) return media;
  const now = Date.now();
  const byBucket = new Map<string, { idx: number; path: string }[]>();
  const out = media.map(m => ({ ...m }));

  out.forEach((m, idx) => {
    const parsed = parseStorageUrl(m.url);
    if (!parsed || !PRIVATE_BUCKETS.has(parsed.bucket)) return;
    const cacheKey = `${parsed.bucket}/${parsed.path}`;
    const hit = signedCache.get(cacheKey);
    if (hit && hit.exp > now) { out[idx].url = hit.url; return; }
    if (!byBucket.has(parsed.bucket)) byBucket.set(parsed.bucket, []);
    byBucket.get(parsed.bucket)!.push({ idx, path: parsed.path });
  });

  const expiresIn = 60 * 60; // 1h
  await Promise.all(Array.from(byBucket.entries()).map(async ([bucket, entries]) => {
    const paths = entries.map(e => e.path);
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, expiresIn);
    if (error || !data) return;
    data.forEach((row: any, i) => {
      if (!row?.signedUrl) return;
      out[entries[i].idx].url = row.signedUrl;
      signedCache.set(`${bucket}/${entries[i].path}`, { url: row.signedUrl, exp: now + (expiresIn - 60) * 1000 });
    });
  }));

  return out;
}

export interface FeedBadge {
  id: string;
  label: string;
  tier: 'team' | 'manager';
  color: string | null;
  is_active: boolean;
  sort_order: number;
  location_id: string | null;
  brand_id: string | null;
  created_by: string | null;
}

export interface FeedPost {
  id: string;
  author_id: string;
  brand_id: string | null;
  location_id: string | null;
  channel_id: string | null;
  badge_id: string | null;
  is_announcement: boolean;
  require_confirm?: boolean;
  subject: string | null;
  body: string;
  media: FeedMedia[];
  pinned: boolean;
  allow_comments: boolean;
  created_at: string;
  edited_at: string | null;
  author: FeedAuthor | null;
  channel: { id: string; name: string; color: string | null } | null;
  badge: FeedBadge | null;
  reactions: { emoji: string; count: number; mine: boolean }[];
  comment_count: number;
  seen_count: number;
  seen_by_me: boolean;
  /** Home store plus any other stores it was sent to (that the viewer can see). */
  store_ids?: string[];
}

export interface FeedChannel {
  id: string;
  name: string;
  slug: string;
  color: string | null;
  icon: string | null;
  sort_order: number;
  audience_type: 'everyone' | 'managers' | string;
}

const POSTS_KEY = (locationId: string | null) => ['announcement-feed', locationId];
const CHANNELS_KEY = (locationId: string | null) => ['announcement-channels', locationId];
const BADGES_KEY = (locationId: string | null) => ['feed-badges', locationId];

export function useAnnouncementFeed(
  activeChannelId: string | 'all' = 'all',
  activeBadgeId: string | 'all' = 'all',
  /** Stores whose posts to read (Chats page filter). Default: the current store only. */
  storeIds?: string[],
) {
  const { user } = useAuth();
  const { currentLocation } = useAppLocation();
  const queryClient = useQueryClient();
  const locationId = currentLocation?.id ?? null;
  const readIds = storeIds?.length ? storeIds : locationId ? [locationId] : [];
  const readKey = readIds.join(',');

  // --- Channels ---
  const channelsQuery = useQuery({
    queryKey: CHANNELS_KEY(locationId),
    enabled: !!locationId,
    queryFn: async (): Promise<FeedChannel[]> => {
      const { data, error } = await supabase
        .from('announcement_channels')
        .select('id, name, slug, color, icon, sort_order, audience_type')
        .or(`location_id.eq.${locationId},and(location_id.is.null,brand_id.not.is.null)`)
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true });
      if (error) throw error;
      return (data ?? []) as FeedChannel[];
    },
  });

  // --- Badges (global + location + brand-scoped, active only) ---
  const badgesQuery = useQuery({
    queryKey: BADGES_KEY(locationId),
    enabled: !!user,
    queryFn: async (): Promise<FeedBadge[]> => {
      let q = supabase
        .from('feed_badges')
        .select('id, label, tier, color, is_active, sort_order, location_id, brand_id, created_by')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('label', { ascending: true });
      if (locationId) {
        q = q.or(`location_id.eq.${locationId},and(location_id.is.null,brand_id.is.null)`);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as FeedBadge[];
    },
  });

  // --- Posts ---
  const postsQuery = useQuery({
    queryKey: [...POSTS_KEY(locationId), activeChannelId, activeBadgeId, readKey],
    enabled: !!locationId && !!user,
    queryFn: async (): Promise<FeedPost[]> => {
      let q = supabase
        .from('announcement_posts')
        .select('id, author_id, brand_id, location_id, channel_id, badge_id, is_announcement, require_confirm, subject, body, media, pinned, pinned_at, allow_comments, created_at, edited_at')
        .is('deleted_at', null)
        .order('pinned', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(Math.min(50 * Math.max(readIds.length, 1), 150));
      if (locationId) {
        // This store's own posts + posts other stores sent here (one row per post id, so no repeats).
        const targeted = Array.from(new Set((await Promise.all(readIds.map(fetchTargetedPostIds))).flat()));
        q = targeted.length
          ? q.or(`location_id.in.(${readKey}),id.in.(${targeted.join(',')})`)
          : q.in('location_id', readIds);
      }
      if (activeChannelId !== 'all') q = q.eq('channel_id', activeChannelId);
      if (activeBadgeId !== 'all') q = q.eq('badge_id', activeBadgeId);
      let { data: posts, error } = await q;
      if (error) throw error;
      if (!posts?.length) return [];
      posts = dedupePostsById(posts);

      const postIds = posts.map(p => p.id);
      const authorIds = Array.from(new Set(posts.map(p => p.author_id)));
      const channelIds = Array.from(new Set(posts.map(p => p.channel_id).filter(Boolean))) as string[];
      const badgeIds = Array.from(new Set(posts.map((p: any) => p.badge_id).filter(Boolean))) as string[];

      const [authorsRes, channelsRes, badgesRes, reactionsRes, commentsRes, readsRes] =
        await Promise.all([
          supabase.from('profiles').select('id, full_name, nickname, profile_photo_url').in('id', authorIds),
          channelIds.length
            ? supabase.from('announcement_channels').select('id, name, color').in('id', channelIds)
            : Promise.resolve({ data: [] as any[], error: null }),
          badgeIds.length
            ? supabase.from('feed_badges').select('id, label, tier, color, is_active, sort_order, location_id, brand_id, created_by').in('id', badgeIds)
            : Promise.resolve({ data: [] as any[], error: null }),
          supabase.from('announcement_reactions').select('post_id, user_id, emoji').in('post_id', postIds),
          supabase.from('announcement_comments').select('post_id').in('post_id', postIds).is('deleted_at', null),
          supabase.from('announcement_reads').select('post_id, user_id').in('post_id', postIds),
        ]);

      const loadError = authorsRes.error ?? channelsRes.error ?? badgesRes.error ?? reactionsRes.error ?? commentsRes.error ?? readsRes.error;
      if (loadError) throw loadError;

      // Other stores each post was also sent to (for the store tag). A missing list only loses the tag.
      const targetsRes = storeIds?.length
        ? await (supabase as any).from('announcement_post_locations').select('post_id, location_id').in('post_id', postIds)
        : null;
      const targets: { post_id: string; location_id: string }[] = Array.isArray(targetsRes?.data) ? targetsRes.data : [];

      const authors = authorsRes.data ?? [];
      const channels = channelsRes.data ?? [];
      const badges = badgesRes.data ?? [];
      const reactions = reactionsRes.data ?? [];
      const comments = commentsRes.data ?? [];
      const reads = readsRes.data ?? [];

      const authorMap = new Map((authors ?? []).map((a: any) => [a.id, a]));
      const channelMap = new Map((channels ?? []).map((c: any) => [c.id, c]));
      const badgeMap = new Map((badges ?? []).map((b: any) => [b.id, b]));

      const built = posts.map((p: any) => {
        const rxs = (reactions ?? []).filter((r: any) => r.post_id === p.id);
        const grouped: Record<string, { count: number; mine: boolean }> = {};
        for (const r of rxs) {
          if (!grouped[r.emoji]) grouped[r.emoji] = { count: 0, mine: false };
          grouped[r.emoji].count += 1;
          if (r.user_id === user!.id) grouped[r.emoji].mine = true;
        }
        const postReads = (reads ?? []).filter((r: any) => r.post_id === p.id);
        return {
          ...p,
          pinned: pinStillActive(p.pinned, p.pinned_at, p.created_at),
          media: (Array.isArray(p.media) ? p.media : []) as unknown as FeedMedia[],
          store_ids: [p.location_id, ...targets.filter((t) => t.post_id === p.id).map((t) => t.location_id)].filter(Boolean),
          author: authorMap.get(p.author_id) ?? null,
          channel: p.channel_id ? channelMap.get(p.channel_id) ?? null : null,
          badge: p.badge_id ? badgeMap.get(p.badge_id) ?? null : null,
          reactions: Object.entries(grouped).map(([emoji, v]) => ({ emoji, ...v })),
          comment_count: (comments ?? []).filter((c: any) => c.post_id === p.id).length,
          seen_count: postReads.length,
          seen_by_me: postReads.some((r: any) => r.user_id === user!.id),
        } as FeedPost;
      });

      await Promise.all(built.map(async (post) => {
        post.media = await signMediaUrls(post.media);
      }));

      return built;
    },
  });

  const [resumeNonce, setResumeNonce] = useState(0);
  useAppResume(() => {
    if (!locationId) return;
    queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
    setResumeNonce((n) => n + 1);
  });

  useEffect(() => {
    if (!locationId) return;
    const channel = supabase
      .channel(`ann-feed-${locationId}-${resumeNonce}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcement_posts', filter: `location_id=in.(${readKey})` }, () => {
        queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcement_post_locations', filter: `location_id=in.(${readKey})` }, () => {
        queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcement_reactions' }, () => {
        queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcement_comments' }, () => {
        queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcement_reads' }, () => {
        queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'feed_badges' }, () => {
        queryClient.invalidateQueries({ queryKey: BADGES_KEY(locationId) });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [locationId, readKey, queryClient, resumeNonce]);

  const markSeen = useCallback(async (postId: string): Promise<boolean> => {
    if (!user) return false;
    const { error } = await supabase
      .from('announcement_reads')
      .insert({ post_id: postId, user_id: user.id });
    if (error) {
      if (error.code === '23505') {
        queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
        return true;
      }
      console.error('[markSeen] failed to record post read', { postId, error });
      return false;
    }
    queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
    return true;
  }, [user, queryClient, locationId]);

  const toggleReaction = useMutation({
    mutationFn: async ({ postId, emoji, mine }: { postId: string; emoji: string; mine: boolean }) => {
      if (!user) throw new Error('Not signed in');
      if (mine) {
        const { error } = await supabase
          .from('announcement_reactions')
          .delete()
          .eq('post_id', postId).eq('user_id', user.id).eq('emoji', emoji);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('announcement_reactions')
          .insert({ post_id: postId, user_id: user.id, emoji });
        if (error) throw error;
      }
    },
    onError: (e: any) => toast.error(e.message ?? 'Reaction failed'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) }),
  });

  const createPost = useMutation({
    mutationFn: async ({
      body, subject, media, channelId, pinned, badgeId, isAnnouncement, requireConfirm, locationIds,
    }: {
      body: string; subject?: string | null; media: FeedMedia[]; channelId: string | null; pinned?: boolean;
      badgeId?: string | null; isAnnouncement?: boolean; requireConfirm?: boolean; locationIds?: string[];
    }) => {
      if (!user || !locationId) throw new Error('Missing context');
      // The current store is always the post's home store; locationIds adds the other receiving stores.
      const { post } = await createFeedPost({ user, locationId, body, subject, media, channelId, pinned, badgeId, isAnnouncement, requireConfirm, locationIds });
      return post;
    },
    onSuccess: () => {
      toast.success('Posted');
      queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
    },
    onError: (e: any) => toast.error(e.message ?? 'Post failed'),
  });

  const createBadge = useMutation({
    mutationFn: async ({ label, color }: { label: string; color?: string | null }) => {
      if (!user || !locationId) throw new Error('Missing context');
      const { data, error } = await supabase.from('feed_badges').insert({
        label: label.trim(),
        tier: 'manager',
        color: color ?? '#3B82F6',
        location_id: locationId,
        created_by: user.id,
      }).select().single();
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success('Badge created');
      queryClient.invalidateQueries({ queryKey: BADGES_KEY(locationId) });
    },
    onError: (e: any) => toast.error(e.message ?? 'Could not create badge'),
  });

  const deletePost = useMutation({
    mutationFn: async (postId: string) => {
      const { error } = await supabase.rpc('soft_delete_announcement_post', { _post_id: postId });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Post deleted');
      queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
    },
    onError: (e: any) => toast.error(e.message ?? 'Delete failed'),
  });

  const updatePost = useMutation({
    mutationFn: async ({ postId, body, pinned }: { postId: string; body?: string; pinned?: boolean }) => {
      const changes: { body?: string; pinned?: boolean; edited_at?: string } = {};
      if (body !== undefined) {
        changes.body = body;
        changes.edited_at = new Date().toISOString();
      }
      if (pinned !== undefined) changes.pinned = pinned;
      const { error } = await supabase
        .from('announcement_posts')
        .update(changes)
        .eq('id', postId);
      if (error) throw error;
    },
    onSuccess: (_, variables) => {
      toast.success(variables.pinned === false ? 'Post unpinned' : 'Post updated');
      queryClient.invalidateQueries({ queryKey: POSTS_KEY(locationId) });
    },
    onError: (e: any) => toast.error(e.message ?? 'Update failed'),
  });

  return {
    posts: postsQuery.data ?? [],
    channels: channelsQuery.data ?? [],
    badges: badgesQuery.data ?? [],
    isLoading: postsQuery.isLoading,
    isFetching: postsQuery.isFetching,
    refetch: postsQuery.refetch,
    markSeen,
    toggleReaction: (postId: string, emoji: string, mine: boolean) => toggleReaction.mutate({ postId, emoji, mine }),
    createPost: createPost.mutateAsync,
    createBadge: createBadge.mutateAsync,
    deletePost: deletePost.mutateAsync,
    updatePost: updatePost.mutateAsync,
  };
}

// --- Standalone badges hook (used for header filter) ---

export function useFeedBadges() {
  const { user } = useAuth();
  const { currentLocation } = useAppLocation();
  const locationId = currentLocation?.id ?? null;

  return useQuery({
    queryKey: BADGES_KEY(locationId),
    enabled: !!user,
    queryFn: async (): Promise<FeedBadge[]> => {
      let q = supabase
        .from('feed_badges')
        .select('id, label, tier, color, is_active, sort_order, location_id, brand_id, created_by')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .order('label', { ascending: true });
      if (locationId) {
        q = q.or(`location_id.eq.${locationId},and(location_id.is.null,brand_id.is.null)`);
      }
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as FeedBadge[];
    },
  });
}

// --- Comments hook (per-post) ---

export interface FeedComment {
  id: string;
  post_id: string;
  author_id: string;
  parent_comment_id: string | null;
  body: string;
  media: CommentGif[];
  created_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  author: FeedAuthor | null;
  reactions: { emoji: string; count: number; mine: boolean }[];
}

export function useAnnouncementComments(postId: string | null, opts?: { subscribe?: boolean; enabled?: boolean }) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const subscribe = opts?.subscribe ?? true;
  const { isAdmin } = useUserRole();
  const enabled = ((opts?.enabled ?? true) || isAdmin) && !!postId && !!user;

  const query = useQuery({
    queryKey: ['announcement-comments', postId, user?.id, isAdmin],
    enabled,
    queryFn: async (): Promise<FeedComment[]> => {
      if (!postId) return [];
      let q = supabase
        .from('announcement_comments')
        .select('id, post_id, author_id, parent_comment_id, body, media, created_at, edited_at, deleted_at')
        .eq('post_id', postId)
        .order('created_at', { ascending: true });
      if (!isAdmin) q = q.is('deleted_at', null);
      const { data, error } = await q;
      if (error) throw error;
      if (!data?.length) return [];
      const ids = Array.from(new Set(data.map(d => d.author_id)));
      const commentIds = data.map(d => d.id);
      const [authorsRes, reactionsRes] = await Promise.all([
        supabase.from('profiles').select('id, full_name, nickname, profile_photo_url').in('id', ids),
        supabase.from('announcement_comment_reactions').select('comment_id, user_id, emoji').in('comment_id', commentIds),
      ]);
      const authorMap = new Map((authorsRes.data ?? []).map((a: any) => [a.id, a]));
      const reactionsByComment = new Map<string, { emoji: string; count: number; mine: boolean }[]>();
      for (const r of (reactionsRes.data ?? []) as any[]) {
        const list = reactionsByComment.get(r.comment_id) ?? [];
        const existing = list.find(x => x.emoji === r.emoji);
        if (existing) {
          existing.count += 1;
          if (r.user_id === user?.id) existing.mine = true;
        } else {
          list.push({ emoji: r.emoji, count: 1, mine: r.user_id === user?.id });
        }
        reactionsByComment.set(r.comment_id, list);
      }
      return data.map(d => ({
        ...d,
        media: allowedCommentGifs(d.media),
        author: authorMap.get(d.author_id) ?? null,
        reactions: reactionsByComment.get(d.id) ?? [],
      })) as FeedComment[];
    },
  });

  useEffect(() => {
    if (!postId || !subscribe) return;
    const channel = supabase
      .channel(`ann-cmt-${postId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcement_comments', filter: `post_id=eq.${postId}` }, () => {
        queryClient.invalidateQueries({ queryKey: ['announcement-comments', postId] });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'announcement_comment_reactions' }, () => {
        queryClient.invalidateQueries({ queryKey: ['announcement-comments', postId] });
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [postId, queryClient, subscribe]);

  const addComment = useMutation({
    mutationFn: async ({ body, parentId, media }: { body: string; parentId?: string | null; media?: CommentGif[] }) => {
      if (!user || !postId) throw new Error('Missing');
      if (media?.some(item => item.type !== 'image/gif' || !isAllowedGifUrl(item.url))) {
        throw new Error('Only Giphy GIFs are allowed');
      }
      const { error } = await supabase.from('announcement_comments').insert({
        post_id: postId, author_id: user.id, body, parent_comment_id: parentId ?? null,
        ...(media ? { media: media.map(item => ({ url: item.url, type: item.type })) } : {}),
      });
      if (error) throw error;
    },
    onError: (e: any) => toast.error(e.message ?? 'Comment failed'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['announcement-comments', postId] }),
  });

  const deleteComment = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('soft_delete_announcement_comment', { _comment_id: id });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['announcement-comments', postId] }),
    onError: (e: any) => toast.error(e.message ?? 'Delete failed'),
  });

  const editComment = useMutation({
    mutationFn: async ({ id, body }: { id: string; body: string }) => {
      const { error } = await supabase.rpc('edit_announcement_comment', { _comment_id: id, _body: body });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['announcement-comments', postId] }),
    onError: (e: any) => toast.error(e.message ?? 'Edit failed'),
  });

  const restoreComment = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc('restore_announcement_comment', { _comment_id: id });
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['announcement-comments', postId] }),
    onError: (e: any) => toast.error(e.message ?? 'Restore failed'),
  });

  const toggleCommentReaction = useMutation({
    mutationFn: async ({ commentId, emoji, mine }: { commentId: string; emoji: string; mine: boolean }) => {
      if (!user) throw new Error('Not signed in');
      if (mine) {
        const { error } = await supabase
          .from('announcement_comment_reactions')
          .delete()
          .eq('comment_id', commentId).eq('user_id', user.id).eq('emoji', emoji);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('announcement_comment_reactions')
          .insert({ comment_id: commentId, user_id: user.id, emoji });
        if (error) throw error;
      }
    },
    onError: (e: any) => toast.error(e.message ?? 'Reaction failed'),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['announcement-comments', postId] }),
  });

  return {
    comments: query.data ?? [],
    isLoading: query.isLoading,
    addComment: (body: string, parentId?: string | null, media?: CommentGif[]) => addComment.mutateAsync({ body, parentId, media }),
    deleteComment: deleteComment.mutateAsync,
    editComment: (id: string, body: string) => editComment.mutateAsync({ id, body }),
    restoreComment: restoreComment.mutateAsync,
    toggleCommentReaction: (commentId: string, emoji: string, mine: boolean) =>
      toggleCommentReaction.mutate({ commentId, emoji, mine }),
  };
}

