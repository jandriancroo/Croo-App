// THE ONE save path for Team Feed posts: the feed composer (useAnnouncementFeed.createPost) and Theo's
// Post announcement tap both call createFeedPost. Insert the post, then push the channel audience.
// Several stores (admin tier, Locations row): the post + its store targets are saved by the
// create_announcement_post RPC (0149), which checks scope in the DB and rejects the whole post if any
// store is out of scope; the push then goes once per person (announcement_post_recipients).
import { supabase } from '@/integrations/supabase/client';
import { dedupeRecipientIds } from '@/lib/announcementLocations';

export interface CreateFeedPostInput {
  user: { id: string; user_metadata?: any };
  locationId: string;
  body: string;
  subject?: string | null;
  media?: any[];
  channelId: string | null;
  pinned?: boolean;
  badgeId?: string | null;
  isAnnouncement?: boolean;
  requireConfirm?: boolean;
  /** Receiving stores (incl. locationId). Omitted or one store = the unchanged single-store path. */
  locationIds?: string[];
}

function targetStores(i: CreateFeedPostInput): string[] {
  return Array.from(new Set([i.locationId, ...(i.locationIds ?? [])].filter(Boolean)));
}

async function createMultiStorePost(i: CreateFeedPostInput, stores: string[]) {
  const { data, error } = await (supabase as any).rpc('create_announcement_post', {
    _location_id: i.locationId,
    _location_ids: stores,
    _channel_id: i.channelId,
    _badge_id: i.badgeId ?? null,
    _is_announcement: !!i.isAnnouncement,
    _require_confirm: !!i.isAnnouncement && !!i.requireConfirm,
    _subject: i.isAnnouncement ? i.subject?.trim() || null : null,
    _body: i.body,
    _media: (i.media ?? []) as any,
    _pinned: !!i.pinned,
  });
  if (error) {
    if (error.code === '42501') throw new Error("You can't post to one of those stores. Nothing was sent.");
    throw error;
  }
  return Array.isArray(data) ? data[0] : data;
}

/** Returns the inserted post and how many people the push went to. */
export async function createFeedPost(i: CreateFeedPostInput): Promise<{ post: any; notified: number }> {
  const { user, locationId, body, subject, channelId, isAnnouncement } = i;
  const stores = targetStores(i);
  const multi = stores.length > 1;
  let data: any;
  if (multi) {
    data = await createMultiStorePost(i, stores);
  } else {
    const { data: locRow } = await supabase.from('locations').select('brand_id, name').eq('id', locationId).single();
    const { data: inserted, error } = await supabase.from('announcement_posts').insert({
      author_id: user.id,
      location_id: locationId,
      brand_id: (locRow as any)?.brand_id ?? null,
      channel_id: channelId,
      badge_id: i.badgeId ?? null,
      is_announcement: !!isAnnouncement,
      require_confirm: !!isAnnouncement && !!i.requireConfirm,
      subject: isAnnouncement ? subject?.trim() || null : null,
      body,
      media: (i.media ?? []) as any,
      pinned: !!i.pinned,
    }).select().single();
    if (error) throw error;
    data = inserted;
  }

  // Push the channel audience (fire-and-forget). The DB trigger backup needs vault secrets that may
  // not be set, so the function is invoked directly for reliability.
  let notified = 0;
  try {
    // One push per person even when they work at several receiving stores (dedupe by post, not store).
    const { data: recipients } = multi
      ? await (supabase as any).rpc('announcement_post_recipients', { _post_id: data?.id })
      : await supabase.rpc('feed_channel_audience_recipients', {
        _location_id: locationId,
        _channel_id: channelId,
      });
    const userIds = dedupeRecipientIds(((recipients as any[]) || []).map((r) => r.user_id), user.id);
    notified = userIds.length;
    if (userIds.length > 0) {
      const senderName = user.user_metadata?.nickname || user.user_metadata?.full_name || 'Team';
      const preview = (subject?.trim() || body || 'Shared a post').slice(0, 140);
      supabase.functions.invoke('send-push-notification', {
        body: {
          user_ids: userIds,
          sender_id: user.id,
          location_id: locationId,
          title: senderName,
          body: preview,
          notification_type: isAnnouncement ? 'announcements' : 'chat_messages',
          data: {
            post_id: (data as any)?.id,
            location_id: locationId,
            channel_id: channelId,
            type: isAnnouncement ? 'announcement' : 'feed_post',
          },
        },
      }).catch((e) => console.warn('feed push failed', e));
    }
  } catch (e) {
    console.warn('feed push dispatch skipped', e);
  }
  return { post: data, notified };
}

/** Theo's Undo (10 minutes): delete the post. The push already went out. */
export async function deleteFeedPost(postId: string) {
  const { error } = await supabase.from('announcement_posts').delete().eq('id', postId);
  if (error) throw error;
}
