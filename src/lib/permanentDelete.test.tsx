import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canPermanentlyDelete } from './permanentDelete';
import { useConfirmCountdown } from '@/hooks/useConfirmCountdown';

const invoke = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: (...a: any[]) => invoke(...a) } } }));
const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));
import PermanentDeleteEmployeeDialog from '@/components/users/PermanentDeleteEmployeeDialog';
import OpenHistoricalCountDialog from '@/components/inventory/OpenHistoricalCountDialog';

const inactive = { id: 't', is_active: false, role: 'team_member' };
describe('canPermanentlyDelete', () => {
  it('only super admin and org admin viewers on inactive, non-admin, other people', () => {
    expect(canPermanentlyDelete({ id: 'v', role: 'super_admin' }, inactive)).toBe(true);
    expect(canPermanentlyDelete({ id: 'v', role: 'org_admin' }, inactive)).toBe(true);
    for (const role of ['admin', 'brand_admin', 'manager', 'shift_manager', 'scheduling_manager', 'team_member', null])
      expect(canPermanentlyDelete({ id: 'v', role }, inactive)).toBe(false);
  });
  it('hidden for active, self, super/org admin targets and already deleted', () => {
    const v = { id: 'v', role: 'super_admin' };
    expect(canPermanentlyDelete(v, { ...inactive, is_active: true })).toBe(false);
    expect(canPermanentlyDelete(v, { ...inactive, id: 'v' })).toBe(false);
    expect(canPermanentlyDelete(v, { ...inactive, role: 'super_admin' })).toBe(false);
    expect(canPermanentlyDelete(v, { ...inactive, role: 'org_admin' })).toBe(false);
    expect(canPermanentlyDelete(v, { ...inactive, deleted_at: '2026-12-08' })).toBe(false);
    expect(canPermanentlyDelete(v, null)).toBe(false);
  });
});

describe('countdown', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); invoke.mockReset(); toast.mockReset(); });
  it('hook counts to zero and resets on reopen', () => {
    const { result, rerender } = renderHook(({ open }) => useConfirmCountdown(open, 5), { initialProps: { open: true } });
    expect(result.current).toBe(5);
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current).toBe(0);
    rerender({ open: false }); rerender({ open: true });
    expect(result.current).toBe(5);
  });
  it('delete button disabled until 0, then calls the delete action once', async () => {
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    const onDeleted = vi.fn(); const onOpenChange = vi.fn();
    render(<PermanentDeleteEmployeeDialog open userId="u1" fullName="Tara Target" onOpenChange={onOpenChange} onDeleted={onDeleted} />);
    expect(screen.getByText('Permanently delete Tara Target?')).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    const btn = screen.getByRole('button', { name: 'Permanently delete in 5s…' });
    expect((btn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(btn); expect(invoke).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.getByRole('button', { name: 'Permanently delete in 4s…' })).toBeTruthy();
    act(() => { vi.advanceTimersByTime(4000); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Permanently delete' })); });
    expect(invoke).toHaveBeenCalledWith('user-service', { body: { action: 'delete', userId: 'u1' } });
    expect(onDeleted).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
  it('server error shows its message and changes nothing', async () => {
    invoke.mockResolvedValue({ data: null, error: { message: 'x', context: { json: async () => ({ error: 'Deactivate this person first' }) } } });
    const onDeleted = vi.fn();
    render(<PermanentDeleteEmployeeDialog open userId="u1" fullName="T" onOpenChange={vi.fn()} onDeleted={onDeleted} />);
    act(() => { vi.advanceTimersByTime(5000); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Permanently delete' })); });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: 'Deactivate this person first', variant: 'destructive' }));
    expect(onDeleted).not.toHaveBeenCalled();
  });
  it('inventory historical dialog keeps its behaviour on the shared hook', () => {
    const onConfirm = vi.fn();
    render(<OpenHistoricalCountDialog open onConfirm={onConfirm} onCancel={vi.fn()} countPeriod="Nov" />);
    expect((screen.getByRole('button', { name: 'Edit in 5s' }) as HTMLButtonElement).disabled).toBe(true);
    act(() => { vi.advanceTimersByTime(5000); });
    fireEvent.click(screen.getByRole('button', { name: 'Edit Count' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
