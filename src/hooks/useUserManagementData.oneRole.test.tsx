import { cleanup, render, screen, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUserManagementData } from './useUserManagementData';

// One person = one role (Dec 14, 2026): the Users list shows the HIGHEST role (not the first row) and
// a role change is one update in place that must really save.
const fx = vi.hoisted(() => ({
  roles: [] as { id: string; user_id: string; role: string }[],
  writes: [] as string[],
  updateReturnsNothing: false,
  toasts: [] as string[],
}));

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'viewer' } }) }));
vi.mock('@/hooks/useUserRole', () => ({
  useUserRole: () => ({ isAdmin: true, isManager: false, isSuperAdmin: false, loading: false }),
}));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: { id: 'store-1' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (t: any) => fx.toasts.push(t.title) }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: (table: string) => {
    let op = 'select'; let payload: any = null; const f: [string, 'eq' | 'in', any][] = [];
    const match = (r: any) => f.every(([k, kind, v]) => (kind === 'eq' ? r[k] === v : v.includes(r[k])));
    const run = () => {
      if (table === 'user_locations') return { data: [{ user_id: 'a' }, { user_id: 'b' }], error: null };
      if (table === 'profiles') return { data: [{ id: 'a', full_name: 'Ana', is_active: true, first_login_at: '2026-01-01' }, { id: 'b', full_name: 'Bo', is_active: true, first_login_at: '2026-01-01' }], error: null };
      if (table !== 'user_roles') return { data: [], error: null };
      if (op === 'select') return { data: fx.roles.filter(match).map((r) => ({ ...r })), error: null };
      if (op === 'update') {
        fx.writes.push(`update ${f[0][2]} -> ${payload.role}`);
        if (fx.updateReturnsNothing) return { data: [], error: null };
        const hit = fx.roles.filter(match); hit.forEach((r) => (r.role = payload.role)); return { data: hit.map((r) => ({ id: r.id })), error: null };
      }
      if (op === 'delete') { fx.writes.push('delete'); const hit = fx.roles.filter(match); fx.roles = fx.roles.filter((r) => !hit.includes(r)); return { data: hit.map((r) => ({ id: r.id })), error: null }; }
      fx.writes.push(`insert ${payload.role}`); return { data: [{ id: 'new' }], error: null };
    };
    const q: any = {
      select: () => q, eq: (k: string, v: unknown) => { f.push([k, 'eq', v]); return q; }, in: (k: string, v: unknown[]) => { f.push([k, 'in', v]); return q; },
      is: () => q, order: () => q, gte: () => q, lte: () => q, limit: () => q, not: () => q, neq: () => q,
      update: (p: any) => { op = 'update'; payload = p; return q; }, insert: (p: any) => { op = 'insert'; payload = p; return q; }, delete: () => { op = 'delete'; return q; },
      single: async () => run(), maybeSingle: async () => run(),
      then: (resolve: any, reject: any) => Promise.resolve(run()).then(resolve, reject),
    };
    return q;
  },
  rpc: async () => ({ data: [], error: null }),
  functions: { invoke: async () => ({ data: null, error: null }) },
  channel: () => ({ on: function () { return this; }, subscribe: function () { return this; } }),
  removeChannel: () => {},
} }));

let api: ReturnType<typeof useUserManagementData>;
function Consumer() {
  api = useUserManagementData();
  return <ul>{api.users.map((u: any) => <li key={u.id}>{u.full_name}:{u.role}</li>)}</ul>;
}
function open() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Consumer /></QueryClientProvider></MemoryRouter>);
}

beforeEach(() => {
  fx.roles = [
    { id: 'a-tm', user_id: 'a', role: 'team_member' }, { id: 'a-sm', user_id: 'a', role: 'shift_manager' }, // team_member row comes back FIRST
    { id: 'b-tm', user_id: 'b', role: 'team_member' },
  ];
  fx.writes = []; fx.updateReturnsNothing = false; fx.toasts = [];
});
afterEach(cleanup);

it('Users list shows the highest role, not the first row', async () => {
  open();
  await screen.findByText('Ana:shift_manager');
  expect(screen.getByText('Bo:team_member')).toBeTruthy();
});

it('role change = one update in place (no delete-all + insert)', async () => {
  open();
  await screen.findByText('Bo:team_member');
  await act(async () => { await api.handleRoleChange('b', 'manager' as any); });
  expect(fx.writes).toEqual(['update b-tm -> manager']);
  expect(fx.toasts).toContain('Success');
});

it('role change on a 2-row person keeps one row (highest updated, extra deleted)', async () => {
  open();
  await screen.findByText('Ana:shift_manager');
  await act(async () => { await api.handleRoleChange('a', 'manager' as any); });
  expect(fx.writes).toEqual(['update a-sm -> manager', 'delete']);
  expect(fx.roles.filter((r) => r.user_id === 'a').map((r) => r.role)).toEqual(['manager']);
});

it('a 0-row update (no permission) shows Error, never Success', async () => {
  fx.updateReturnsNothing = true;
  open();
  await screen.findByText('Bo:team_member');
  await act(async () => { await api.handleRoleChange('b', 'manager' as any); });
  expect(fx.toasts).toEqual(['Error']);
  await waitFor(() => expect(fx.writes).toEqual(['update b-tm -> manager']));
});
