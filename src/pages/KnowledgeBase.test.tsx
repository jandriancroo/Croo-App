import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import KnowledgeBase from './KnowledgeBase';

const mocks = vi.hoisted(() => ({ admin: false, editor: false, drafts: false, search: vi.fn(), save: vi.fn(), signed: vi.fn(), rpc: vi.fn() }));
vi.mock('@/components/Layout', () => ({ Layout: ({ children }: any) => <main>{children}</main> }));
vi.mock('@/components/PageTitle', () => ({ PageTitle: ({ children }: any) => <h1>{children}</h1> }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'fixture-user' } }) }));
vi.mock('@/hooks/useUserRole', () => ({ useUserRole: () => ({ isSuperAdmin: mocks.admin }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { storage: { from: () => ({ createSignedUrls: mocks.signed }) }, rpc: (...a: unknown[]) => mocks.rpc(...a) } }));
vi.mock('@/lib/knowledgeBase', async importOriginal => {
  const real = await importOriginal<typeof import('@/lib/knowledgeBase')>();
  return { ...real, searchKb: mocks.search, saveKbArticle: mocks.save, fetchKbIndex: async () => ({
    categories: [{ id: 'c1', name: 'Dashboard', sort_order: 1 }, { id: 'c2', name: 'Logs', sort_order: 3 }],
    articles: [{ id: 'a1', title: 'Closing guide', slug: 'closing', body: 'Count the cash carefully.', status: 'published' }, ...((mocks.admin || mocks.drafts) ? [{ id: 'a2', title: 'Draft guide', slug: 'draft', body: 'Private draft', status: 'draft' }] : [])],
    tags: [], categoryLinks: [{ article_id: 'a1', category_id: 'c1' }, { article_id: 'a1', category_id: 'c2' }, ...((mocks.admin || mocks.drafts) ? [{ article_id: 'a2', category_id: 'c1' }] : [])], tagLinks: [],
  }) };
});
function mount(path = '/knowledge-base') {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[path]}><KnowledgeBase /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => { mocks.admin = false; mocks.editor = false; mocks.drafts = false; mocks.rpc.mockReset(); mocks.rpc.mockImplementation(async () => ({ data: mocks.editor, error: null })); mocks.search.mockReset(); mocks.save.mockReset(); });
afterEach(cleanup);
describe('Knowledge Base interactions without live requests', () => {
  it('allows a published article in multiple categories and no editor for ordinary users', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: /I\. Dashboard/ }));
    fireEvent.click(screen.getByRole('button', { name: /II\. Logs/ }));
    expect(screen.getAllByRole('button', { name: 'Closing guide' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'New article' })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Closing guide' })[0]);
    expect(await screen.findByText('Count the cash carefully.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit article' })).toBeNull();
  });
  it('uses server results even when their text does not contain the query', async () => {
    mocks.search.mockResolvedValue([{ id: 'a1', title: 'Closing guide', match_type: 'title', title_hl: '<mark>Closing</mark> guide', snippet_hl: 'Count the cash.' }]);
    mount();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search Knowledge Base' }), { target: { value: 'server-only-synonym' } });
    expect(await screen.findByRole('button', { name: /Closing guide Count the cash/ })).toBeTruthy();
    expect(mocks.search).toHaveBeenCalledWith('server-only-synonym');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByRole('button', { name: /I\. Dashboard/ })).toBeTruthy();
  });
  it('super admins can open the editor, title auto-generates the slug until edited', async () => {
    mocks.admin = true;
    mount();
    await waitFor(() => expect(screen.getByRole('button', { name: 'New article' })).not.toBeDisabled());
    fireEvent.click(screen.getByRole('button', { name: 'New article' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Cash Closing Guide' } });
    expect(screen.getByLabelText('Slug')).toHaveValue('cash-closing-guide');
    fireEvent.change(screen.getByLabelText('Slug'), { target: { value: 'custom-guide' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'New title' } });
    expect(screen.getByLabelText('Slug')).toHaveValue('custom-guide');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(mocks.save).not.toHaveBeenCalled();
  });
  it('shows search failure without losing category browsing', async () => {
    mocks.search.mockRejectedValue(new Error('offline'));
    mount('/knowledge-base?q=cash');
    expect(await screen.findByText('Search is unavailable. Please try again.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(await screen.findByRole('button', { name: /I\. Dashboard/ })).toBeTruthy();
  });
});

describe('Knowledge Base editor allowlist (0171)', () => {
  const drafts = () => ({ articles: [{ id: 'a1', title: 'Closing guide', slug: 'closing', body: 'Count the cash carefully.', status: 'published' }, { id: 'a2', title: 'Draft guide', slug: 'draft', body: 'Private draft', status: 'draft' }] });
  it('an allowlisted editor can create and edit but not delete', async () => {
    mocks.admin = false; mocks.editor = true; mocks.drafts = true;
    mount('/knowledge-base?article=a2');
    expect(await screen.findByText('Private draft')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit article' })).toBeTruthy());
    expect(screen.getByRole('button', { name: 'Edit article' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete article' })).toBeNull();
    cleanup();
    mount();
    expect(await screen.findByRole('button', { name: 'New article' })).toBeTruthy();
  });
  it('a user the server does not list as an editor gets no editing controls', async () => {
    mocks.admin = false; mocks.editor = false;
    mount('/knowledge-base?article=a1');
    expect(await screen.findByText('Count the cash carefully.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'New article' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Edit article' })).toBeNull();
  });
  it('super admin still sees Delete article', async () => {
    mocks.admin = true;
    mount('/knowledge-base?article=a1');
    expect(await screen.findByRole('button', { name: 'Delete article' })).toBeTruthy();
  });
});
