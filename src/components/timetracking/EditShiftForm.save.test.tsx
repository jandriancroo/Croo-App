import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// Every database touch goes through these spies; direct table writes must never happen in Save.
const rpc = vi.fn();
const tableInsert = vi.fn();
const tableUpdate = vi.fn();
const tableDelete = vi.fn();
const tableSelectRows = vi.fn(() => [] as any[]);
vi.mock('@/integrations/supabase/client', () => {
  const selectChain: any = {};
  ['select', 'eq', 'gte', 'lte', 'order'].forEach((m) => { selectChain[m] = vi.fn(() => selectChain); });
  selectChain.then = (resolve: any) => resolve({ data: tableSelectRows(), error: null });
  return {
    supabase: {
      auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'mgr-1' } } })) },
      rpc: (...args: any[]) => rpc(...args),
      functions: { invoke: vi.fn() },
      from: vi.fn(() => ({
        ...selectChain,
        insert: (...a: any[]) => { tableInsert(...a); return { error: null }; },
        update: (...a: any[]) => { tableUpdate(...a); return { eq: () => ({ error: null }) }; },
        delete: (...a: any[]) => { tableDelete(...a); return { eq: () => ({ error: null }) }; },
      })),
    },
  };
});
const toastError = vi.fn();
vi.mock('sonner', () => ({ toast: { error: (...a: any[]) => toastError(...a), success: vi.fn() } }));

import { EditShiftForm } from './EditShiftForm';

const TZ = 'America/Los_Angeles';
const DAY = '2026-12-08';
const p = (id: string, punch_type: string, local: string, notes: string | null = null) => ({
  id, punch_type, punch_time: new Date(`${local}-08:00`).toISOString(), notes, location_id: 'loc-1', user_id: 'emp-1',
});
const shift = [
  p('in', 'clock_in', `${DAY}T09:00:17`),
  p('bs', 'break_start', `${DAY}T12:00:41`, '30 minute unpaid break'),
  p('be', 'break_end', `${DAY}T12:30:05`, '30 minute unpaid break'),
  p('out', 'clock_out', `${DAY}T17:00:59`),
];

function renderForm(extra: Partial<Parameters<typeof EditShiftForm>[0]> = {}) {
  const onSave = vi.fn();
  const onStale = vi.fn();
  render(
    <EditShiftForm dayPunches={shift} userId="emp-1" locationId="loc-1" shiftDate={DAY} timezone={TZ}
      onSave={onSave} onCancel={vi.fn()} onDelete={vi.fn()} onStale={onStale} {...extra} />,
  );
  return { onSave, onStale };
}

beforeEach(() => {
  [rpc, tableInsert, tableUpdate, tableDelete, toastError].forEach((f) => f.mockReset());
  tableSelectRows.mockReset();
  tableSelectRows.mockReturnValue(shift);
});

describe('Fix D: Edit Shift save is all-or-nothing', () => {
  it('a failure during save changes nothing, keeps the dialog open with the edits, and shows the error', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'connection reset mid-save' } });
    const { onSave } = renderForm();
    fireEvent.change(screen.getByDisplayValue('17:00'), { target: { value: '17:30' } });
    fireEvent.click(screen.getByText('Save Changes'));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(String(toastError.mock.calls[0][0])).toContain('Nothing was saved');
    // exactly one all-or-nothing call, carrying only the changed clock-out
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][0]).toBe('save_shift_edits');
    expect(rpc.mock.calls[0][1].p_updates).toEqual([
      { id: 'out', punch_time: new Date(`${DAY}T17:30:00-08:00`).toISOString(), is_auto_punched_out: false },
    ]);
    // no direct per-row writes, dialog not closed, edit still on screen
    expect(tableInsert).not.toHaveBeenCalled();
    expect(tableUpdate).not.toHaveBeenCalled();
    expect(tableDelete).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByDisplayValue('17:30')).toBeInTheDocument();
    expect(screen.getByText('Save Changes')).not.toBeDisabled();
  });

  it('a successful save closes the dialog', async () => {
    rpc.mockResolvedValue({ data: { updated: 1 }, error: null });
    const { onSave } = renderForm();
    fireEvent.change(screen.getByDisplayValue('17:00'), { target: { value: '17:30' } });
    fireEvent.click(screen.getByText('Save Changes'));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(tableUpdate).not.toHaveBeenCalled();
  });
});

describe('Fix G: a tablet tap during the save is never overwritten or missed', () => {
  it('server reports STALE_SHIFT -> nothing written, latest punches reloaded, manager told, dialog not closed', async () => {
    // The tablet added a Start Break tap after the dialog opened; the server's in-transaction check sees it.
    const tap = p('tablet-tap', 'break_start', `${DAY}T15:00:02`);
    tableSelectRows.mockReturnValue([...shift, tap]);
    rpc.mockResolvedValue({ data: null, error: { message: 'STALE_SHIFT' } });
    const { onSave, onStale } = renderForm();
    fireEvent.change(screen.getByDisplayValue('17:00'), { target: { value: '17:30' } });
    fireEvent.click(screen.getByText('Save Changes'));

    await waitFor(() => expect(onStale).toHaveBeenCalledTimes(1));
    // the save sent the snapshot the dialog opened with, so the server could detect the new tap
    const args = rpc.mock.calls[0][1];
    expect(args.p_expected.map((e: any) => e.id)).toEqual(['in', 'bs', 'be', 'out']);
    expect(args.p_window_from).toBeTruthy();
    expect(args.p_window_to).toBeTruthy();
    // reloaded punches include the tablet tap; manager sees the conflict message
    expect(onStale.mock.calls[0][0].map((x: any) => x.id)).toContain('tablet-tap');
    expect(String(toastError.mock.calls[0][0])).toContain('This shift changed while you were editing');
    expect(onSave).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(tableInsert).not.toHaveBeenCalled();
    expect(tableUpdate).not.toHaveBeenCalled();
    expect(tableDelete).not.toHaveBeenCalled();
  });
});
