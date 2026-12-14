import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({ result: null as any, calls: 0 }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => {
      h.calls += 1;
      const c: any = { select: () => c, eq: () => c, maybeSingle: () => Promise.resolve(h.result) };
      return c;
    },
  },
}));
import { useTabletModeSetting } from './useTabletModeSetting';

beforeEach(() => { h.calls = 0; });

describe('useTabletModeSetting (punch clock reads Tablet mode; fails closed)', () => {
  it('no request and off while nobody is on the punch screen', () => {
    h.result = { data: { tablet_mode_enabled: true }, error: null };
    const { result } = renderHook(() => useTabletModeSetting('store1', null));
    expect(result.current).toBe(false);
    expect(h.calls).toBe(0);
  });

  it('on only when the store row says true', async () => {
    h.result = { data: { tablet_mode_enabled: true }, error: null };
    const { result } = renderHook(() => useTabletModeSetting('store1', 'ana'));
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('off for: false, no row, missing column (migration not applied), any error', async () => {
    for (const r of [
      { data: { tablet_mode_enabled: false }, error: null },
      { data: null, error: null },
      { data: null, error: { message: 'column location_settings.tablet_mode_enabled does not exist' } },
    ]) {
      h.result = r;
      const { result } = renderHook(() => useTabletModeSetting('store1', 'ana'));
      await new Promise((res) => setTimeout(res, 0));
      expect(result.current).toBe(false);
    }
  });
});
