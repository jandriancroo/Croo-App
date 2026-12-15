import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemporaryTaskDetailsDialog } from './TemporaryTaskDetailsDialog';

// RC-121: a corrective action ("Sign Corrective Action") task can only be closed by signing.
// While the write-up loads, or if it fails to load, the generic Quick Task dialog with its
// complete button must never show.
const state = vi.hoisted(() => ({
  writeUpMode: 'ok' as 'ok' | 'error' | 'hang',
  taskUpdates: [] as { table: string; payload: any }[],
  writeUpUpdates: [] as any[],
  uploads: [] as string[],
}));

vi.mock('@/lib/auth', () => ({ useAuth: () => ({ user: { id: 'emp-1', email: 'emp@example.invalid' } }) }));
vi.mock('@/hooks/useIsIOS', () => ({ useIsIOS: () => false }));
// Store-time display (2026-12-15): the dialog reads the store zone; the app always has a LocationProvider.
vi.mock('@/hooks/useLocationTimezone', () => ({ useLocationTimezone: () => ({ timezone: 'America/Los_Angeles', timezoneLoading: false, formatStore: (_t: string, _p: string) => '' }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const writeUp = {
  id: 'wu-1', reason: 'Late arrival', issue_description: 'Arrived late.', next_steps: 'Be on time.',
  notes_bullets: null, photo_url: null, created_at: '2026-12-11T17:00:00Z', signed_at: null,
  employee_id: 'emp-1', location_id: 'loc-1', created_by_profile: { full_name: 'Manager Mike' },
};

vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: (table: string) => {
    let action = 'read';
    let payload: any = null;
    const run = () => {
      if (action === 'update') {
        if (table === 'temporary_tasks') state.taskUpdates.push({ table, payload });
        if (table === 'employee_writeups') state.writeUpUpdates.push(payload);
        return Promise.resolve({ data: [{ id: 'task-1', completed_at: '2026-12-11T18:00:00Z', is_active: false }], error: null });
      }
      if (table === 'employee_writeups') {
        if (state.writeUpMode === 'hang') return new Promise(() => {});
        if (state.writeUpMode === 'error') return Promise.resolve({ data: null, error: { message: 'boom' } });
        return Promise.resolve({ data: writeUp, error: null });
      }
      if (table === 'temporary_tasks') return Promise.resolve({ data: { id: 'task-1', completed_at: null, is_active: true }, error: null });
      return Promise.resolve({ data: [], error: null });
    };
    const q: any = {
      select: () => q, eq: () => q, in: () => q, is: () => q, order: () => q,
      single: () => run(), maybeSingle: () => run(),
      then: (res: any, rej: any) => run().then(res, rej),
      insert: () => { action = 'insert'; return q; },
      update: (p: any) => { action = 'update'; payload = p; return q; },
    };
    return q;
  },
  storage: { from: () => ({
    upload: async (name: string) => { state.uploads.push(name); return { data: {}, error: null }; },
    getPublicUrl: () => ({ data: { publicUrl: 'https://example.invalid/sig.png' } }),
  }) },
  functions: { invoke: async () => ({ data: null, error: null }) },
} }));

const writeUpTask = { id: 'task-1', title: 'Sign Corrective Action: Late arrival', task_style: 'quick', write_up_id: 'wu-1', accent_color: '#ef4444' };
const regularTask = { id: 'task-2', title: 'Wipe the counters', task_style: 'quick', write_up_id: null };

const onOpenChange = vi.fn();
const onComplete = vi.fn();
const wrap = (task: any) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <TemporaryTaskDetailsDialog open onOpenChange={onOpenChange} task={task} onComplete={onComplete} />
    </QueryClientProvider>,
  );
};

const completeButtons = () =>
  screen.queryAllByRole('button').filter((b) => /^(mark )?complete( task|d)?$/i.test((b.textContent || '').trim()));

beforeEach(() => {
  state.writeUpMode = 'ok';
  state.taskUpdates = [];
  state.writeUpUpdates = [];
  state.uploads = [];
  onOpenChange.mockClear();
  onComplete.mockClear();
  // Force landscape so the signature pad is shown (jsdom defaults to 1024x768).
  Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1024 });
  Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 768 });
  (HTMLCanvasElement.prototype as any).getContext = () => ({
    scale: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), clearRect: vi.fn(),
  });
  (HTMLCanvasElement.prototype as any).toDataURL = () => 'data:image/png;base64,iVBORw0KGgo=';
  (globalThis as any).fetch = vi.fn(async () => ({ blob: async () => new Blob(['x'], { type: 'image/png' }) }));
});
afterEach(() => cleanup());

describe('RC-121 corrective action signature gate', () => {
  it('while the write-up is loading: shows loading state and no complete button', async () => {
    state.writeUpMode = 'hang';
    wrap(writeUpTask);
    expect(await screen.findByText('Loading corrective action...')).toBeInTheDocument();
    expect(completeButtons()).toHaveLength(0);
    expect(screen.queryByText('Wipe the counters')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(state.taskUpdates).toHaveLength(0);
  });

  it('when the write-up fails to load: shows error + Retry, no complete button', async () => {
    state.writeUpMode = 'error';
    wrap(writeUpTask);
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.getByText(/Couldn't load this corrective action/)).toBeInTheDocument();
    expect(completeButtons()).toHaveLength(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).find((b) => b.textContent?.trim() === 'Close')!);
    // Close (X) and our Close button both close without completing.
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(state.taskUpdates).toHaveLength(0);

    // Retry re-runs the fetch; once it succeeds the signature view appears.
    state.writeUpMode = 'ok';
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Acknowledge Corrective Action')).toBeInTheDocument();
    expect(completeButtons()).toHaveLength(0);
  });

  it('when loaded: renders the signature view; cancel leaves the task incomplete', async () => {
    wrap(writeUpTask);
    expect(await screen.findByText('Acknowledge Corrective Action')).toBeInTheDocument();
    expect(completeButtons()).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Cancel/ }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(state.taskUpdates).toHaveLength(0);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('signing requires a real stroke, then completes the task', async () => {
    const { container } = wrap(writeUpTask);
    await screen.findByText('Acknowledge Corrective Action');
    await waitFor(() => expect(container.ownerDocument.querySelector('canvas')).toBeTruthy());
    const canvas = container.ownerDocument.querySelector('canvas')!;
    const confirm = screen.getByRole('button', { name: /Confirm/ });

    // A tap with no movement is not a signature.
    fireEvent.mouseDown(canvas, { clientX: 10, clientY: 10 });
    fireEvent.mouseUp(canvas);
    expect(confirm).toBeDisabled();

    // Drawing a stroke enables Confirm.
    fireEvent.mouseDown(canvas, { clientX: 10, clientY: 10 });
    fireEvent.mouseMove(canvas, { clientX: 40, clientY: 30 });
    fireEvent.mouseMove(canvas, { clientX: 80, clientY: 50 });
    fireEvent.mouseUp(canvas);
    expect(confirm).toBeEnabled();

    fireEvent.click(confirm);
    await waitFor(() => expect(state.taskUpdates.length).toBeGreaterThan(0));
    expect(state.uploads).toHaveLength(1);
    expect(state.writeUpUpdates[0]).toMatchObject({ signature_url: 'https://example.invalid/sig.png' });
    expect(state.writeUpUpdates[0].signed_at).toBeTruthy();
    expect(state.taskUpdates[0].payload).toMatchObject({ is_active: false });
    await waitFor(() => expect(onComplete).toHaveBeenCalled());
  });

  it('a regular task without write_up_id still shows its complete button', async () => {
    wrap(regularTask);
    expect(await screen.findByText('Wipe the counters')).toBeInTheDocument();
    await waitFor(() => expect(completeButtons().length).toBeGreaterThan(0));
    fireEvent.click(completeButtons()[0]);
    await waitFor(() => expect(state.taskUpdates.length).toBe(1));
  });
});
