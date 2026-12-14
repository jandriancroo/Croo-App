import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Layout } from './Layout';
import { DockToastProvider } from '@/contexts/DockToastContext';
import { TooltipProvider } from '@/components/ui/tooltip';

// Profile menu -> "My Alerts" link (desktop dropdown + mobile sheet menu).
const state = vi.hoisted(() => ({ isMobile: false, role: 'team_member', isAdmin: false }));

vi.mock('@/lib/auth', () => ({
  useAuth: () => ({ user: { id: 'staff-1', email: 'staff@example.invalid' }, signOut: vi.fn() }),
  AuthProvider: ({ children }: any) => children,
}));
vi.mock('@/hooks/use-mobile', async (orig) => ({
  ...(await orig<any>()),
  useIsMobile: () => state.isMobile,
}));
vi.mock('@/hooks/useDuo', () => ({ useDuo: () => ({ isDuo: false, isOpen: false, isFolded: false }) }));
vi.mock('@/hooks/useUserRole', () => ({
  useUserRole: () => ({
    role: state.role, loading: false, isAdmin: state.isAdmin, isManager: false, isOrgAdmin: false,
    isShiftManager: false, canViewSalesAndLabor: false, canViewTimecards: false, isSuperAdmin: false,
    isBrandAdmin: false, hasPermission: () => false,
  }),
}));
vi.mock('@/hooks/useLocation', () => ({
  useLocation: () => ({
    isChecklistOnlyLocation: false, currentLocation: { id: 'loc-1', name: 'Test Store' },
    setCurrentLocation: vi.fn(), isSwitching: false, switchingTo: null, locations: [{ id: 'loc-1', name: 'Test Store' }],
  }),
  useOptionalLocation: () => null,
}));
vi.mock('@/hooks/usePushNotifications', () => ({ usePushNotifications: () => ({}) }));
vi.mock('@/hooks/useOnboardingTour', () => ({
  useOnboardingTour: () => ({ runTour: false, setRunTour: vi.fn(), completeTour: vi.fn(), replayTour: vi.fn(), isEligible: false }),
}));
vi.mock('@/hooks/useInventoryMode', () => ({ useInventoryMode: () => ({ mode: null, isConfigured: false }) }));
vi.mock('@/hooks/useChatUnreadCounts', () => ({ useChatUnreadCounts: () => ({ counts: { total: 0 } }) }));
vi.mock('@/integrations/supabase/client', () => {
  const q: any = new Proxy({}, { get: (_t, k) => {
    if (k === 'then') return (res: any) => Promise.resolve({ data: [], error: null }).then(res);
    if (k === 'single' || k === 'maybeSingle') return async () => ({ data: null, error: null });
    return () => q;
  } });
  return { supabase: { from: () => q, rpc: async () => ({ data: null, error: null }), channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {}, auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } } };
});

const Where = () => <div data-testid="where">{useLocation().pathname}</div>;

const renderLayout = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
      <DockToastProvider>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Layout><Where /></Layout>
        <Routes><Route path="*" element={null} /></Routes>
      </MemoryRouter>
    </DockToastProvider>
      </TooltipProvider>
    </QueryClientProvider>,
  );
};

beforeEach(() => { (globalThis as any).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }; });
afterEach(() => { cleanup(); state.isMobile = false; state.role = 'team_member'; state.isAdmin = false; });

describe('Profile menu My Alerts link', () => {
  it('desktop: profile dropdown has "My Alerts" and it opens /my-alerts', async () => {
    renderLayout();
    const triggers = await screen.findAllByRole('button');
    // The profile trigger is the one showing the signed-in person's avatar/name (not the Time dropdown).
    const avatarTrigger = triggers.find(b => b.getAttribute('aria-haspopup') === 'menu' && /staff@example/.test(b.textContent || ''));
    expect(avatarTrigger).toBeTruthy();
    fireEvent.pointerDown(avatarTrigger!, { button: 0, ctrlKey: false, pointerType: 'mouse' });
    const item = await screen.findByRole('menuitem', { name: /my alerts/i });
    expect(screen.getByRole('menuitem', { name: /settings/i })).toBeInTheDocument();
    fireEvent.click(item);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/my-alerts'));
  });

  it('mobile: sheet menu has "My Alerts" and it opens /my-alerts', async () => {
    state.isMobile = true;
    renderLayout();
    const more = await screen.findByTitle('More options');
    fireEvent.click(more);
    const btn = await screen.findByRole('button', { name: /my alerts/i });
    fireEvent.click(btn);
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/my-alerts'));
  });
});
