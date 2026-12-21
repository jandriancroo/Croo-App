import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const duoState = vi.hoisted(() => ({ isDuo: false }));
vi.mock('@/hooks/useDuo', () => ({ useDuo: () => ({ isDuo: duoState.isDuo }), useDuoSafeAutoFocus: () => false }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { PostComposer } from './PostComposer';

const channels = [{ id: 'ch', name: 'Everyone', slug: 'all', color: null, icon: null, sort_order: 0, audience_type: 'everyone' }];

function renderComposer() {
  return render(
    <PostComposer open onOpenChange={() => {}} channels={channels} badges={[]} canAnnounce canCreateBadges={false}
      onSubmit={vi.fn()} />,
  );
}

function headerOf(title: string) {
  return screen.getByText(title).closest('div') as HTMLElement;
}

describe('PostComposer header clears the sheet close X', () => {
  it('non-Duo: header reserves right space (pr-14) so Post sits left of the X; X still rendered', () => {
    duoState.isDuo = false;
    renderComposer();
    const header = headerOf('New post');
    expect(header.className).toContain('pr-14');
    expect(header.className).not.toContain('px-4');
    expect(screen.getByRole('button', { name: 'Post' }).closest('div')).toBe(header);
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('Duo: header Post stays hidden and header padding is unchanged (pr-4)', () => {
    duoState.isDuo = true;
    renderComposer();
    const header = headerOf('New post');
    expect(header.className).toContain('pr-4');
    expect(header.className).not.toContain('pr-14');
    expect(header.querySelector('button')).toBeNull();
  });
});
