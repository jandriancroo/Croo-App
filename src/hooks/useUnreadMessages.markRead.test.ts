import { beforeEach, describe, expect, it, vi } from 'vitest';

const updateEq2 = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({ update: () => ({ eq: () => ({ eq: (...a: unknown[]) => updateEq2(...a) }) }) }),
  },
}));
const triggerChatCountRefetch = vi.fn();
vi.mock('@/hooks/useChatUnreadCounts', () => ({ triggerChatCountRefetch: () => triggerChatCountRefetch() }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: null }) }));

import { markChatAsRead, onChatMarkedRead } from './useUnreadMessages';
import { announceMessageRead, onMessageRead } from '@/lib/readReceiptEvents';

beforeEach(() => { updateEq2.mockReset(); triggerChatCountRefetch.mockReset(); });

describe('markChatAsRead refreshes every badge on this device', () => {
  it('refreshes the tab counts and tells the chat list which chat was read', async () => {
    updateEq2.mockResolvedValue({ error: null });
    const seen: string[] = [];
    const stop = onChatMarkedRead(id => seen.push(id));
    await markChatAsRead('chat-1', 'user-1');
    stop();
    await markChatAsRead('chat-2', 'user-1');
    expect(triggerChatCountRefetch).toHaveBeenCalledTimes(2);
    expect(seen).toEqual(['chat-1']);
  });

  it('a failed save refreshes nothing', async () => {
    updateEq2.mockResolvedValue({ error: { message: 'nope' } });
    const seen: string[] = [];
    const stop = onChatMarkedRead(id => seen.push(id));
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    await markChatAsRead('chat-1', 'user-1');
    stop(); err.mockRestore();
    expect(triggerChatCountRefetch).not.toHaveBeenCalled();
    expect(seen).toEqual([]);
  });
});

describe('read receipt events', () => {
  it('only the matching message re-checks', () => {
    const a = vi.fn(); const b = vi.fn();
    const stopA = onMessageRead('m-1', a); const stopB = onMessageRead('m-2', b);
    announceMessageRead('m-1');
    expect(a).toHaveBeenCalledTimes(1); expect(b).not.toHaveBeenCalled();
    stopA(); stopB();
    announceMessageRead('m-1');
    expect(a).toHaveBeenCalledTimes(1);
  });
});
