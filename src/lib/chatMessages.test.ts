// The chat push must carry the chat's store so each recipient's per-store chat push setting applies.
// Fallbacks: sender's default store, then no store at all (legacy flag only). A lookup failure never blocks the push.
import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
  invoke: vi.fn(async (_fn: string, _opts: { body: Record<string, any> }) => ({ data: null, error: null })),
  tables: {} as Record<string, any>,
  rpc: vi.fn(),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const cfg = h.tables[table] ?? {};
      const q: any = {
        select: () => q,
        eq: () => q,
        neq: () => q,
        in: () => q,
        order: () => q,
        maybeSingle: () =>
          cfg.reject ? Promise.reject(new Error('boom')) : Promise.resolve({ data: cfg.maybeSingle ?? null, error: null }),
        single: () =>
          cfg.reject ? Promise.reject(new Error('boom')) : Promise.resolve({ data: cfg.single ?? null, error: null }),
        then: (res: any) => Promise.resolve({ data: cfg.rows ?? [], error: cfg.error ?? null }).then(res),
      };
      return q;
    },
    functions: { invoke: h.invoke },
    rpc: h.rpc,
  },
}));

vi.mock('@/utils/displayName', () => ({ getDisplayName: (fullName: string | null) => fullName ?? '' }));

import { pushChatMessage, canDeleteChatMessage, adminUnsendMessage } from './chatMessages';

const SENDER = 'sender-1';
const OTHER = 'other-1';

function sentBody() {
  expect(h.invoke).toHaveBeenCalledTimes(1);
  const [fn, opts] = h.invoke.mock.calls[0] as [string, { body: Record<string, any> }];
  expect(fn).toBe('send-push-notification');
  return opts.body;
}

beforeEach(() => {
  h.invoke.mockClear();
  h.rpc.mockReset();
  h.rpc.mockResolvedValue({ error: null });
  h.tables = {
    chat_members: { rows: [{ user_id: OTHER }] },
    chats: { maybeSingle: { location_id: 'loc-1' } },
    profiles: { single: { full_name: 'Jordan Andrian', nickname: null, default_location_id: 'loc-9' } },
  };
});

describe('pushChatMessage store routing', () => {
  it('sends the chat\'s own store so per-store chat settings apply', async () => {
    await pushChatMessage('chat-1', SENDER, 'hello', 'message', 'msg-1');
    const body = sentBody();
    expect(body.location_id).toBe('loc-1');
    // everything the push has always carried is unchanged
    expect(body.user_ids).toEqual([OTHER]);
    expect(body.sender_id).toBe(SENDER);
    expect(body.notification_type).toBe('chat_messages');
    expect(body.title).toBe('Jordan Andrian');
    expect(body.body).toBe('hello');
    expect(body.data).toEqual({ chat_id: 'chat-1', type: 'message', message_id: 'msg-1' });
  });

  it('falls back to the sender\'s default store when the chat has none', async () => {
    h.tables.chats = { maybeSingle: { location_id: null } };
    await pushChatMessage('chat-1', SENDER, 'hello');
    const body = sentBody();
    expect(body.location_id).toBe('loc-9');
    expect(body.data).toEqual({ chat_id: 'chat-1', type: 'message' });
  });

  it('sends with no store when neither the chat nor the sender has one', async () => {
    h.tables.chats = { maybeSingle: { location_id: null } };
    h.tables.profiles = { single: { full_name: 'Jordan Andrian', nickname: null, default_location_id: null } };
    await pushChatMessage('chat-1', SENDER, 'hello');
    expect('location_id' in sentBody()).toBe(false);
  });

  it('still pushes when the store lookup blows up', async () => {
    h.tables.chats = { reject: true };
    await pushChatMessage('chat-1', SENDER, 'hello');
    const body = sentBody();
    expect(body.location_id).toBe('loc-9');
  });

  it('does not push when nobody else is in the chat', async () => {
    h.tables.chat_members = { rows: [] };
    await pushChatMessage('chat-1', SENDER, 'hello');
    expect(h.invoke).not.toHaveBeenCalled();
  });
});

describe('single-message delete access', () => {
  const other = { isOwnMessage: false, canUnsend: true, isAnnouncement: false, senderRoles: ['team_member'] };
  it('own message requires the unchanged canUnsend gate', () => {
    expect(canDeleteChatMessage({ ...other, isOwnMessage: true })).toBe(true);
    expect(canDeleteChatMessage({ ...other, isOwnMessage: true, canUnsend: false })).toBe(false);
  });
  it('admin can remove another non-admin message', () => {
    expect(canDeleteChatMessage(other)).toBe(true);
    expect(canDeleteChatMessage({ ...other, canUnsend: false })).toBe(false);
  });
  it.each(['admin', 'org_admin', 'super_admin'])('protects sender role %s even with another lower role', role => {
    expect(canDeleteChatMessage({ ...other, senderRoles: ['team_member', role] })).toBe(false);
  });
  it('does not expand protected roles to brand_admin or fbc', () => {
    expect(canDeleteChatMessage({ ...other, senderRoles: ['brand_admin'] })).toBe(true);
    expect(canDeleteChatMessage({ ...other, senderRoles: ['fbc'] })).toBe(true);
  });
  it('hides moderation until sender roles are loaded', () => {
    expect(canDeleteChatMessage({ ...other, senderRoles: undefined })).toBe(false);
  });
  it('announcement chats forbid other-sender deletion but retain own gate', () => {
    expect(canDeleteChatMessage({ ...other, isAnnouncement: true })).toBe(false);
    expect(canDeleteChatMessage({ ...other, isAnnouncement: true, isOwnMessage: true })).toBe(true);
  });
  it('pending and deleted messages cannot be removed', () => {
    expect(canDeleteChatMessage({ ...other, isPending: true })).toBe(false);
    expect(canDeleteChatMessage({ ...other, isDeleted: true })).toBe(false);
  });
  it('admin removal sends only the message id', async () => {
    await adminUnsendMessage('message');
    expect(h.rpc).toHaveBeenCalledWith('admin_unsend_message', { _message_id: 'message' });
  });
  it('admin refusal propagates for the existing error toast', async () => {
    h.rpc.mockResolvedValue({ error: { code: '42501', message: 'Not allowed' } });
    await expect(adminUnsendMessage('message')).rejects.toMatchObject({ code: '42501' });
  });
});
