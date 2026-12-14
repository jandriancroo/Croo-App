import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ result: { data: [] as any, error: null as any }, calls: [] as any[] }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const chain: any = {
        select: (c: string) => { m.calls.push(['select', table, c]); return chain; },
        eq: (c: string, v: string) => { m.calls.push(['eq', c, v]); return chain; },
        order: () => chain,
        limit: async () => m.result,
      };
      return chain;
    },
  },
}));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: null }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ isAdmin: false }) }));

import { fetchTargetedPostIds } from './useAnnouncementFeed';

beforeEach(() => { m.calls = []; });

describe('fetchTargetedPostIds (posts other stores sent to this store)', () => {
  it('reads targets for this store only and returns each post id once', async () => {
    m.result = { data: [{ post_id: 'p1' }, { post_id: 'p2' }, { post_id: 'p1' }, { post_id: null }], error: null };
    expect(await fetchTargetedPostIds('a2')).toEqual(['p1', 'p2']);
    expect(m.calls).toContainEqual(['select', 'announcement_post_locations', 'post_id']);
    expect(m.calls).toContainEqual(['eq', 'location_id', 'a2']);
  });
  it('before the migration is live (table missing) the feed falls back to this store only', async () => {
    m.result = { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    expect(await fetchTargetedPostIds('a2')).toEqual([]);
  });
});
