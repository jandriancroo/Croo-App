import { renderHook, waitFor, act, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAnnouncementComments } from './useAnnouncementFeed';

const mocks = vi.hoisted(() => ({
  admin: false,
  from: vi.fn(),
  rpc: vi.fn(),
  toast: vi.fn(),
  filter: vi.fn(),
  select: vi.fn(),
}));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'author' } }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ isAdmin: mocks.admin }) }));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: null }) }));
vi.mock('@/lib/appResume', () => ({ useAppResume: vi.fn() }));
vi.mock('@/lib/feedPosts', () => ({ createFeedPost: vi.fn() }));
vi.mock('sonner', () => ({ toast: { error: mocks.toast } }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.admin = false;
  const q = {
    select: mocks.select,
    eq: vi.fn().mockReturnThis(),
    is: mocks.filter,
    order: vi.fn().mockReturnThis(),
    then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
  };
  mocks.select.mockReturnValue(q);
  mocks.filter.mockReturnValue(q);
  mocks.from.mockReturnValue(q);
  mocks.rpc.mockResolvedValue({ error: null });
});
afterEach(cleanup);

function commentsHook() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return renderHook(() => useAnnouncementComments('post', { subscribe: false }), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}

describe('announcement comment reads and actions', () => {
  it('regular users keep the live-only deleted_at filter', async () => {
    const { result } = commentsHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mocks.filter).toHaveBeenCalledWith('deleted_at', null);
  });
  it('admins request deleted_at and do not hide deleted comments', async () => {
    mocks.admin = true;
    const { result } = commentsHook();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(mocks.filter).not.toHaveBeenCalled();
    expect(mocks.select.mock.calls[0][0].split(', ')).toContain('deleted_at');
  });
  it('edits pass only comment id and body to the server', async () => {
    const { result } = commentsHook();
    await act(async () => { await result.current.editComment('comment', 'Updated'); });
    expect(mocks.rpc).toHaveBeenCalledWith('edit_announcement_comment', { _comment_id: 'comment', _body: 'Updated' });
  });
  it('deletes pass only comment id to the existing server action', async () => {
    const { result } = commentsHook();
    await act(async () => { await result.current.deleteComment('comment'); });
    expect(mocks.rpc).toHaveBeenCalledWith('soft_delete_announcement_comment', { _comment_id: 'comment' });
  });
  it('restores pass only comment id to the server', async () => {
    const { result } = commentsHook();
    await act(async () => { await result.current.restoreComment('comment'); });
    expect(mocks.rpc).toHaveBeenCalledWith('restore_announcement_comment', { _comment_id: 'comment' });
  });
  it.each(['edit', 'restore', 'delete'] as const)('%s failures reject and show an error toast', async action => {
    mocks.rpc.mockResolvedValue({ error: { message: 'Not allowed', code: '42501' } });
    const { result } = commentsHook();
    await act(async () => {
      const request = action === 'edit' ? result.current.editComment('comment', 'Updated') : action === 'restore' ? result.current.restoreComment('comment') : result.current.deleteComment('comment');
      await expect(request).rejects.toMatchObject({ code: '42501' });
    });
    expect(mocks.toast).toHaveBeenCalledWith('Not allowed');
  });
});