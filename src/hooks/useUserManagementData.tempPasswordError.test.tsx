import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useUserManagementData } from './useUserManagementData';
import { UserManagementDialogs } from '@/components/users/UserManagementDialogs';

// RC-114: Set Temporary Password must show the server's real rejection, not
// "Edge Function returned a non-2xx status code".
const fixture = vi.hoisted(() => ({
  invokeResult: null as any,
  invokes: [] as any[],
  toasts: [] as any[],
}));

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/hooks/useUserRole', () => ({
  useUserRole: () => ({ isAdmin: true, isManager: false, isSuperAdmin: true, loading: false }),
}));
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: null }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: (t: any) => { fixture.toasts.push(t); } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: () => {
    const q: any = {
      select: () => q, eq: () => q, in: () => q, is: () => q, order: () => q, neq: () => q, or: () => q,
      single: async () => ({ data: null, error: null }),
      maybeSingle: async () => ({ data: null, error: null }),
      then: (resolve: any) => resolve({ data: [], error: null }),
    };
    return q;
  },
  rpc: async () => ({ data: [], error: null }),
  functions: { invoke: async (name: string, opts: any) => { fixture.invokes.push({ name, opts }); return fixture.invokeResult; } },
} }));

function Harness() {
  const data = useUserManagementData();
  return (
    <>
      <button onClick={() => { data.setTempPasswordUser({ id: 'u-1', full_name: 'Alyssa', email: 'a@example.com' } as any); data.setTempPassword(''); data.setIsTempPasswordDialogOpen(true); }}>
        open
      </button>
      <UserManagementDialogs data={data} />
    </>
  );
}

function openDialog() {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Harness /></QueryClientProvider></MemoryRouter>);
  fireEvent.click(screen.getByText('open'));
}

const non2xx = (body: string, status: number, type = 'application/json') => ({
  data: null,
  error: Object.assign(new Error('Edge Function returned a non-2xx status code'), {
    name: 'FunctionsHttpError',
    context: new Response(body, { status, headers: { 'Content-Type': type } }),
  }),
});

async function submit(password = 'Maple!River42') {
  fireEvent.change(screen.getByLabelText('Temporary Password'), { target: { value: password } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Set Password' })); });
}

beforeEach(() => { fixture.invokeResult = null; fixture.invokes = []; fixture.toasts = []; });
afterEach(cleanup);

it('shows the server { error } text inline and in the toast on a non-2xx reply', async () => {
  fixture.invokeResult = non2xx(JSON.stringify({ error: 'Password is known to be leaked' }), 422);
  openDialog();
  await submit();
  const alert = await screen.findByTestId('temp-password-error');
  expect(alert.textContent).toContain('Password is known to be leaked');
  expect(alert.textContent).not.toContain('non-2xx');
  expect(fixture.invokes[0].opts.body).toEqual({ action: 'set-password', userId: 'u-1', password: 'Maple!River42' });
  const errToast = fixture.toasts.find((t) => t.variant === 'destructive');
  expect(errToast.description).toBe('Password is known to be leaked');
  // Dialog stays open so the admin can read the error.
  expect(screen.getByText('Set Temporary Password')).toBeTruthy();
});

it('shows a { message } body', async () => {
  fixture.invokeResult = non2xx(JSON.stringify({ message: 'New password should be different from the old password.' }), 400);
  openDialog();
  await submit();
  expect((await screen.findByTestId('temp-password-error')).textContent).toContain('New password should be different from the old password.');
});

it('shows a plain-text body with the HTTP status', async () => {
  fixture.invokeResult = non2xx('Service unavailable', 503, 'text/plain');
  openDialog();
  await submit();
  expect((await screen.findByTestId('temp-password-error')).textContent).toContain('Service unavailable (HTTP 503)');
});

it('never shows the bare non-2xx text when the body is empty', async () => {
  fixture.invokeResult = non2xx('', 500, 'text/plain');
  openDialog();
  await submit();
  const alert = await screen.findByTestId('temp-password-error');
  expect(alert.textContent).toContain('HTTP 500');
  expect(alert.textContent).not.toContain('non-2xx');
});

it('clears the error when the password is edited or generated, and on success closes', async () => {
  fixture.invokeResult = non2xx(JSON.stringify({ error: 'Password is known to be leaked' }), 422);
  openDialog();
  await submit();
  await screen.findByTestId('temp-password-error');
  fireEvent.change(screen.getByLabelText('Temporary Password'), { target: { value: 'Maple!River43' } });
  expect(screen.queryByTestId('temp-password-error')).toBeNull();

  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Set Password' })); });
  await screen.findByTestId('temp-password-error');
  fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
  expect(screen.queryByTestId('temp-password-error')).toBeNull();

  fixture.invokeResult = { data: { success: true }, error: null };
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Set Password' })); });
  await waitFor(() => expect(screen.queryByText('Set Temporary Password')).toBeNull());
  expect(fixture.toasts.some((t) => t.title === 'Success')).toBe(true);
});

it('reopening the dialog starts with no error', async () => {
  fixture.invokeResult = non2xx(JSON.stringify({ error: 'Password is known to be leaked' }), 422);
  openDialog();
  await submit();
  await screen.findByTestId('temp-password-error');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByText('Set Temporary Password')).toBeNull());
  fireEvent.click(screen.getByText('open'));
  expect(screen.getByText('Set Temporary Password')).toBeTruthy();
  expect(screen.queryByTestId('temp-password-error')).toBeNull();
});
