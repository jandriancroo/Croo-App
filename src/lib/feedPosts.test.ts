import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  insert: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'locations') return { select: () => ({ eq: () => ({ single: async () => ({ data: { brand_id: 'brand1' } }) }) }) };
      return {
        insert: (row: any) => { m.insert(table, row); return { select: () => ({ single: async () => ({ data: { id: 'single-post', ...row }, error: null }) }) }; },
      };
    },
    rpc: (...args: any[]) => m.rpc(...args),
    functions: { invoke: (...args: any[]) => m.invoke(...args) },
  },
}));

import { createFeedPost } from './feedPosts';

const user = { id: 'author', user_metadata: { full_name: 'Jordan' } };
const base = { user, locationId: 'a1', body: 'Hello', subject: 'Update', channelId: 'ch1', isAnnouncement: true };

beforeEach(() => {
  m.insert.mockReset(); m.rpc.mockReset(); m.invoke.mockReset().mockResolvedValue({});
});

describe('createFeedPost', () => {
  it('single store (no locationIds) keeps the old insert + channel audience push', async () => {
    m.rpc.mockResolvedValue({ data: [{ user_id: 'u1' }, { user_id: 'author' }], error: null });
    const r = await createFeedPost(base);
    expect(m.insert).toHaveBeenCalledWith('announcement_posts', expect.objectContaining({ location_id: 'a1', brand_id: 'brand1', is_announcement: true }));
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith('feed_channel_audience_recipients', { _location_id: 'a1', _channel_id: 'ch1' });
    expect(r.notified).toBe(1);
    expect(m.invoke.mock.calls[0][1].body.user_ids).toEqual(['u1']);
  });

  it('locationIds with only the current store is still the single-store path', async () => {
    m.rpc.mockResolvedValue({ data: [], error: null });
    await createFeedPost({ ...base, locationIds: ['a1', 'a1'] });
    expect(m.insert).toHaveBeenCalledTimes(1);
    expect(m.rpc).not.toHaveBeenCalledWith('create_announcement_post', expect.anything());
  });

  it('several stores go through the scope-checked RPC and push once per person', async () => {
    m.rpc.mockImplementation(async (fn: string) => {
      if (fn === 'create_announcement_post') return { data: { id: 'multi-post' }, error: null };
      if (fn === 'announcement_post_recipients') return { data: [{ user_id: 'u1' }, { user_id: 'u2' }, { user_id: 'u1' }, { user_id: 'author' }], error: null };
      return { data: null, error: null };
    });
    const r = await createFeedPost({ ...base, locationIds: ['a1', 'a2', 'a3'] });
    expect(m.insert).not.toHaveBeenCalled();
    expect(m.rpc).toHaveBeenCalledWith('create_announcement_post', expect.objectContaining({ _location_id: 'a1', _location_ids: ['a1', 'a2', 'a3'], _channel_id: 'ch1', _is_announcement: true, _subject: 'Update' }));
    expect(m.rpc).toHaveBeenCalledWith('announcement_post_recipients', { _post_id: 'multi-post' });
    expect(m.invoke).toHaveBeenCalledTimes(1);
    expect(m.invoke.mock.calls[0][1].body.user_ids).toEqual(['u1', 'u2']);
    expect(m.invoke.mock.calls[0][1].body.data.post_id).toBe('multi-post');
    expect(r).toEqual({ post: { id: 'multi-post' }, notified: 2 });
  });

  it('a store outside scope rejects the whole post with a plain message and sends no push', async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'Not allowed to post to store x' } });
    await expect(createFeedPost({ ...base, locationIds: ['a1', 'zz'] })).rejects.toThrow("You can't post to one of those stores. Nothing was sent.");
    expect(m.invoke).not.toHaveBeenCalled();
  });
});
