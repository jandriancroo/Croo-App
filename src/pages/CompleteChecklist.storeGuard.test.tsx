import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation as useRouterLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CompleteChecklist from './CompleteChecklist';

const fx = vi.hoisted(() => ({
  current: 'sewell' as string | null,
  checklistLocation: 'mullica' as string | null,
  calls: [] as { table: string; op: string; filters: Record<string, unknown>; payload?: any }[],
}));

vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: fx.current ? { id: fx.current, name: fx.current } : null }) }));
vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'krissy' } }) }));
vi.mock('@/hooks/useUserRole', async (orig) => ({ ...(await orig<any>()), useUserRole: () => ({ role: 'manager', isAdmin: false, isManager: true, isShiftManager: false }) }));
vi.mock('@/components/Layout', () => ({ Layout: ({ children }: any) => <div>{children}</div> }));
vi.mock('@/components/checklists/run/ChecklistRunView', () => ({ ChecklistRunView: () => <div data-testid="checklist-body">checklist body</div> }));
vi.mock('@/components/equipment-check/EquipmentCheckLayer', () => ({ EquipmentCheckBanners: () => null }));

vi.mock('@/integrations/supabase/client', () => {
  const make = (table: string) => {
    const call = { table, op: 'select', filters: {} as Record<string, unknown>, payload: undefined as any };
    fx.calls.push(call);
    const result = () => {
      if (table === 'checklists') return { data: { id: 'cl-mh', title: 'Temp Check #1 MH', location_id: fx.checklistLocation, frequency: 'daily', template_type: 'standard' }, error: null };
      if (table === 'checklist_items') return { data: [{ id: 'i1', checklist_id: 'cl-mh', question: 'Walk-in', item_type: 'temperature', order_index: 0 }], error: null };
      if (table === 'checklist_submissions' && call.op === 'insert') return { data: { id: 'new-sub' }, error: null };
      if (table === 'location_settings') return { data: { timezone: 'America/New_York', close_time: '04:00' }, error: null };
      return { data: [], error: null };
    };
    const q: any = {
      select: () => q,
      insert: (p: any) => { call.op = 'insert'; call.payload = p; return q; },
      update: (p: any) => { call.op = 'update'; call.payload = p; return q; },
      upsert: (p: any) => { call.op = 'upsert'; call.payload = p; return q; },
      eq: (k: string, v: unknown) => { call.filters[k] = v; return q; },
      is: () => q, gte: () => q, lte: () => q, in: () => q, not: () => q, order: () => q, limit: () => q,
      single: async () => result(),
      maybeSingle: async () => result(),
      then: (res: any, rej: any) => Promise.resolve(result()).then(res, rej),
    };
    return q;
  };
  return {
    supabase: {
      from: (t: string) => make(t),
      rpc: async () => ({ data: null, error: null }),
      channel: () => { const c: any = { on: () => c, subscribe: () => c }; return c; },
      removeChannel: () => {},
      storage: { from: () => ({}) },
    },
  };
});

function Where() { const l = useRouterLocation(); return <div data-testid="path">{l.pathname}</div>; }
function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/complete-checklist/cl-mh']}>
        <Where />
        <Routes>
          <Route path="/complete-checklist/:id" element={<CompleteChecklist />} />
          <Route path="/dashboard" element={<div>dash</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const submissionCalls = () => fx.calls.filter((c) => c.table === 'checklist_submissions');

beforeEach(() => { fx.current = 'sewell'; fx.checklistLocation = 'mullica'; fx.calls = []; localStorage.clear(); });
afterEach(cleanup);

it("Mullica Hill checklist opened while Sewell is selected: back to dashboard, no submission lookup or insert", async () => {
  open();
  await waitFor(() => expect(screen.getByTestId('path')).toHaveTextContent('/dashboard'));
  await new Promise((r) => setTimeout(r, 150));
  expect(submissionCalls()).toEqual([]);
  expect(screen.queryByTestId('checklist-body')).toBeNull();
});

it('same store: checklist opens and the submission is looked up under the checklist own store', async () => {
  fx.current = 'mullica';
  open();
  await screen.findByTestId('checklist-body');
  await waitFor(() => expect(submissionCalls().length).toBeGreaterThan(0));
  expect(screen.getByTestId('path')).toHaveTextContent('/complete-checklist/cl-mh');
  const scoped = submissionCalls().filter((c) => c.op === 'insert' || 'location_id' in c.filters);
  expect(scoped.length).toBeGreaterThan(0);
  for (const c of scoped) {
    if (c.op === 'insert') expect(c.payload.location_id).toBe('mullica');
    else expect(c.filters.location_id).toBe('mullica');
  }
});

it('org-wide checklist (no store) opens under any selected store and uses the selected store', async () => {
  fx.checklistLocation = null;
  open();
  await screen.findByTestId('checklist-body');
  await waitFor(() => expect(submissionCalls().length).toBeGreaterThan(0));
  expect(screen.getByTestId('path')).toHaveTextContent('/complete-checklist/cl-mh');
  const ins = submissionCalls().find((c) => c.op === 'insert');
  expect(ins?.payload.location_id).toBe('sewell');
});
