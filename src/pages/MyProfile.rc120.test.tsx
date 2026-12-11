import { cleanup, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MyProfile from './MyProfile';

// RC-120: My Profile shows the signed-in user's own records and hiring documents, in selfView mode.
const state = vi.hoisted(() => ({ user: { id: 'staff-1' } as null | { id: string }, records: [] as any[], i9: [] as any[] }));

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/hooks/useDuo', () => ({ useDuo: () => ({ isDuo: false, isOpen: false }) }));
vi.mock('@/components/Layout', () => ({ Layout: ({ children }: any) => <div>{children}</div> }));
vi.mock('@/components/ImageCropDialog', () => ({ ImageCropDialog: () => null }));
vi.mock('@/components/PhotoPickerButton', () => ({ PhotoPickerButton: () => null }));
vi.mock('@/components/users/MyPunchPinCard', () => ({ MyPunchPinCard: () => <div data-testid="pin-card" /> }));
vi.mock('@/components/users/EmployeeRecordsSection', () => ({ EmployeeRecordsSection: (p: any) => { state.records.push(p); return <div data-testid="records" />; } }));
vi.mock('@/components/users/I9DocumentsSection', () => ({ I9DocumentsSection: (p: any) => { state.i9.push(p); return <div data-testid="i9" />; } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: () => {
    const q: any = { select: () => q, eq: () => q, single: async () => ({ data: { full_name: 'Staff One', email: 'staff@example.invalid', phone_number: '', birthday: null, profile_photo_url: null, nickname: '' }, error: null }) };
    return q;
  },
} }));

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><MyProfile /></MemoryRouter></QueryClientProvider>);
};

afterEach(() => { cleanup(); state.records = []; state.i9 = []; state.user = { id: 'staff-1' }; });

describe('RC-120 MyProfile', () => {
  it('renders own records and hiring documents with selfView below the PIN card', async () => {
    renderPage();
    const records = await screen.findByTestId('records');
    const i9 = screen.getByTestId('i9');
    const pin = screen.getByTestId('pin-card');
    expect(pin.compareDocumentPosition(records) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(records.compareDocumentPosition(i9) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(state.records.at(-1)).toMatchObject({ userId: 'staff-1', selfView: true });
    expect(state.i9.at(-1)).toMatchObject({ userId: 'staff-1', selfView: true });
    expect(screen.queryByText(/employee notes/i)).toBeNull();
    expect(screen.queryByText(/request hiring documents/i)).toBeNull();
  });

  it('renders neither section when no user is signed in', async () => {
    state.user = null;
    renderPage();
    await screen.findByTestId('pin-card');
    expect(screen.queryByTestId('records')).toBeNull();
    expect(screen.queryByTestId('i9')).toBeNull();
  });
});
