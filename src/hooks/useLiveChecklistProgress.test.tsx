import React from 'react';
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const handlers: Array<() => void> = [];
const removeChannel = vi.fn();
const onSpy = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    channel: () => {
      const ch: any = {
        on: (_type: string, filter: unknown, cb: () => void) => { onSpy(filter); handlers.push(cb); return ch; },
        subscribe: () => ch,
      };
      return ch;
    },
    removeChannel: (...args: unknown[]) => removeChannel(...args),
  },
}));

import { LIVE_PROGRESS_KEYS, useLiveChecklistProgress } from './useLiveChecklistProgress';

function setup(locationId: string | undefined) {
  const qc = new QueryClient();
  const invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue();
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useLiveChecklistProgress(locationId), { wrapper });
  return { invalidate, hook };
}

beforeEach(() => { vi.useFakeTimers(); handlers.length = 0; removeChannel.mockClear(); onSpy.mockClear(); });
afterEach(() => { vi.useRealTimers(); });

describe('useLiveChecklistProgress', () => {
  it('listens to checkmark changes only', () => {
    setup('loc-1');
    expect(onSpy).toHaveBeenCalledWith({ event: '*', schema: 'public', table: 'checklist_responses' });
  });

  it('a burst of ticks refreshes each on-screen progress query once', () => {
    const { invalidate } = setup('loc-1');
    for (let i = 0; i < 25; i++) handlers[0]();
    expect(invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1500);
    expect(invalidate).toHaveBeenCalledTimes(LIVE_PROGRESS_KEYS.length);
    for (const key of LIVE_PROGRESS_KEYS) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey: [key], refetchType: 'active' });
    }
    handlers[0]();
    vi.advanceTimersByTime(1500);
    expect(invalidate).toHaveBeenCalledTimes(LIVE_PROGRESS_KEYS.length * 2);
  });

  it('closing the screen stops listening and cancels a pending refresh', () => {
    const { invalidate, hook } = setup('loc-1');
    handlers[0]();
    hook.unmount();
    vi.advanceTimersByTime(5000);
    expect(removeChannel).toHaveBeenCalledTimes(1);
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('does nothing without a store', () => {
    setup(undefined);
    expect(onSpy).not.toHaveBeenCalled();
  });
});
