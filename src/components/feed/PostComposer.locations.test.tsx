import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useDuo', () => ({ useDuo: () => ({ isDuo: false }), useDuoSafeAutoFocus: () => false }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { PostComposer } from './PostComposer';
import { announcementScopeLocations } from '@/lib/announcementLocations';

const stores = [
  { id: 'a1', name: 'Hemet', organization_id: 'orgA' },
  { id: 'a2', name: 'Palm Springs', organization_id: 'orgA' },
  { id: 'a3', name: 'Beaumont', organization_id: 'orgA' },
  { id: 'b1', name: 'Other org store', organization_id: 'orgB' },
];
const channels = [{ id: 'ch', name: 'Everyone', slug: 'all', color: null, icon: null, sort_order: 0, audience_type: 'everyone' }];
const onSubmit = vi.fn();

function renderComposer(roles: { isAdmin: boolean; isOrgAdmin?: boolean }) {
  const scope = announcementScopeLocations(stores, stores[0], roles);
  return render(
    <PostComposer open onOpenChange={() => {}} channels={channels} badges={[]} canAnnounce canCreateBadges={false}
      onSubmit={onSubmit} locationOptions={scope} currentLocationId="a1" />,
  );
}

async function post() {
  fireEvent.change(screen.getByPlaceholderText('Share something with the team...'), { target: { value: 'Hi all' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Post' })); });
}

beforeEach(() => { onSubmit.mockReset().mockResolvedValue({}); });

describe('PostComposer Locations row', () => {
  it('manager: no Locations row, posts to the current store only (no locationIds)', async () => {
    renderComposer({ isAdmin: false });
    expect(screen.queryByTestId('composer-locations')).toBeNull();
    await post();
    expect(onSubmit.mock.calls[0][0].locationIds).toBeUndefined();
  });

  it('admin: row sits under Audience, defaults to the current store, lists only own-org stores', () => {
    renderComposer({ isAdmin: true });
    const row = screen.getByTestId('composer-locations');
    const audience = screen.getByText('Audience');
    expect(audience.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const boxes = within(row).getAllByRole('checkbox');
    expect(boxes.map(b => b.getAttribute('aria-label'))).toEqual(['Hemet', 'Beaumont', 'Palm Springs']);
    expect(within(row).getByRole('checkbox', { name: 'Hemet' }).getAttribute('data-state')).toBe('checked');
    expect(within(row).getByRole('checkbox', { name: 'Palm Springs' }).getAttribute('data-state')).toBe('unchecked');
    expect(within(row).queryByText('Other org store')).toBeNull();
  });

  it('Select all ticks only the scoped stores and the post carries exactly those ids', async () => {
    renderComposer({ isAdmin: true, isOrgAdmin: true });
    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    expect(screen.getByText('Sending to 3 stores. Each person gets it once.')).toBeTruthy();
    await post();
    expect(onSubmit.mock.calls[0][0].locationIds).toEqual(['a1', 'a3', 'a2']);
  });

  it('ticking one extra store sends to two; the current store cannot be unticked', async () => {
    renderComposer({ isAdmin: true });
    const row = screen.getByTestId('composer-locations');
    fireEvent.click(within(row).getByRole('checkbox', { name: 'Palm Springs' }));
    fireEvent.click(within(row).getByRole('checkbox', { name: 'Hemet' }));
    expect((within(row).getByRole('checkbox', { name: 'Hemet' }) as HTMLButtonElement).disabled).toBe(true);
    await post();
    expect(onSubmit.mock.calls[0][0].locationIds).toEqual(['a1', 'a2']);
  });

  it('admin who leaves only the current store ticked sends a one-store post', async () => {
    renderComposer({ isAdmin: true });
    await post();
    expect(onSubmit.mock.calls[0][0].locationIds).toEqual(['a1']);
  });
});
