import { describe, expect, it, vi } from 'vitest';

const db: { row: any; error: any } = { row: null, error: null };
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.row, error: db.error }) }) }),
    }),
  },
}));

import { fetchTipPoolingEnabled, shouldSyncTipsOnClose, tipPoolingFromRow } from './tipPooling';

describe('per-store tip pooling switch', () => {
  it('defaults ON for existing stores (missing row, NULL, or true)', () => {
    expect(tipPoolingFromRow(null)).toBe(true);
    expect(tipPoolingFromRow(undefined)).toBe(true);
    expect(tipPoolingFromRow({})).toBe(true);
    expect(tipPoolingFromRow({ tip_pooling_enabled: null })).toBe(true);
    expect(tipPoolingFromRow({ tip_pooling_enabled: true })).toBe(true);
    expect(tipPoolingFromRow({ tip_pooling_enabled: false })).toBe(false);
  });

  it('a failed read (e.g. column not migrated yet) counts as ON', async () => {
    db.row = null; db.error = { message: 'column does not exist' };
    expect(await fetchTipPoolingEnabled('loc')).toBe(true);
    db.error = null; db.row = { tip_pooling_enabled: false };
    expect(await fetchTipPoolingEnabled('loc')).toBe(false);
  });

  it('ON: first close syncs, re-close skips, explicit resync syncs (unchanged behavior)', () => {
    expect(shouldSyncTipsOnClose({ tipPoolingEnabled: true, hasBeenClosedBefore: false })).toBe(true);
    expect(shouldSyncTipsOnClose({ tipPoolingEnabled: true, hasBeenClosedBefore: true })).toBe(false);
    expect(shouldSyncTipsOnClose({ tipPoolingEnabled: true, hasBeenClosedBefore: true, resyncTips: true })).toBe(true);
  });

  it('OFF: never syncs, even on first close or explicit resync', () => {
    expect(shouldSyncTipsOnClose({ tipPoolingEnabled: false, hasBeenClosedBefore: false })).toBe(false);
    expect(shouldSyncTipsOnClose({ tipPoolingEnabled: false, hasBeenClosedBefore: true, resyncTips: true })).toBe(false);
  });
});
