import { describe, it, expect, vi, beforeEach } from 'vitest';

const maybeSingle = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: (...a: any[]) => maybeSingle(...a) }) }) }) },
}));

import { fetchStoreBreakLengths } from './fetchStoreBreakLengths';

beforeEach(() => maybeSingle.mockReset());

describe('fetchStoreBreakLengths', () => {
  it('returns the store row lengths', async () => {
    maybeSingle.mockResolvedValue({ data: { meal_break_duration: 20, rest_break_duration: 15 }, error: null });
    expect(await fetchStoreBreakLengths('loc-1')).toEqual({ meal_break_duration: 20, rest_break_duration: 15 });
  });
  it('no row, error or no location -> null (the old 30/10)', async () => {
    maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await fetchStoreBreakLengths('loc-1')).toBeNull();
    maybeSingle.mockResolvedValue({ data: null, error: { message: 'x' } });
    expect(await fetchStoreBreakLengths('loc-1')).toBeNull();
    expect(await fetchStoreBreakLengths(null)).toBeNull();
  });
});
