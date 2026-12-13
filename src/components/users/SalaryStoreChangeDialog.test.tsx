import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SalaryStoreChangeDialog } from './SalaryStoreChangeDialog';
import { SalaryDeactivateDialog } from './SalaryDeactivateDialog';

afterEach(cleanup);
const names: Record<string, string> = { a: 'Mullica Hill', b: 'Sewell', d: 'Glassboro' };
const salary = { id: 's1', location_id: 'a', weekly_salary: 1200, effective_from: '2026-12-01', effective_to: null,
  splits: [{ location_id: 'a', percentage: 50 }, { location_id: 'b', percentage: 50 }] };
const stores = (ids: string[]) => ids.map((id) => ({ id, name: names[id] }));
const share = (name: string) => (screen.getByLabelText(`${name} share (%)`) as HTMLInputElement).value;

function renderPrompt(over: Partial<React.ComponentProps<typeof SalaryStoreChangeDialog>> = {}) {
  const onDecide = vi.fn();
  const onCancel = vi.fn();
  render(<SalaryStoreChangeDialog open personName="Gina GM" salary={salary} added={[]} removed={[]} keptStores={stores(['a', 'b'])}
    storeName={(id) => names[id]} changeDate="2026-12-12" canManage onCancel={onCancel} onDecide={onDecide} {...over} />);
  return { onDecide, onCancel };
}

describe('salary prompt when stores change on a salaried person', () => {
  it('store added: asks to add it, offers an even 3-way split; keep or save', () => {
    const { onDecide } = renderPrompt({ added: ['d'], keptStores: stores(['a', 'b', 'd']) });
    expect(screen.getByText('Add Glassboro to the salary split?')).toBeInTheDocument();
    expect(screen.getByText(/Days before 2026-12-12 keep what was booked/)).toBeInTheDocument();
    expect([share('Mullica Hill'), share('Sewell'), share('Glassboro')]).toEqual(['33.3', '33.3', '33.4']);
    fireEvent.click(screen.getByRole('button', { name: 'Keep current split' }));
    expect(onDecide).toHaveBeenLastCalledWith({ kind: 'keep' });
    fireEvent.change(screen.getByLabelText('Glassboro share (%)'), { target: { value: '20' } });
    expect([share('Mullica Hill'), share('Sewell')]).toEqual(['40', '40']);
    fireEvent.click(screen.getByRole('button', { name: 'Save split' }));
    expect(onDecide).toHaveBeenLastCalledWith({ kind: 'split', rows: [
      { location_id: 'a', percentage: '40' }, { location_id: 'b', percentage: '40' }, { location_id: 'd', percentage: '20' }] });
  });

  it('split store removed: its share ends from the change date; re-divide the rest or end the salary (no "keep")', () => {
    const { onDecide } = renderPrompt({ removed: ['b'], keptStores: stores(['a', 'd']) });
    expect(screen.getByText('Update salary split')).toBeInTheDocument();
    expect(screen.getByText(/Sewell is coming off their profile, so its share ends from 2026-12-12/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Keep current split' })).not.toBeInTheDocument();
    expect(share('Mullica Hill')).toBe('100');
    expect(screen.queryByLabelText('Sewell share (%)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Split salary to Glassboro' }));
    expect([share('Mullica Hill'), share('Glassboro')]).toEqual(['50', '50']);
    fireEvent.click(screen.getByRole('button', { name: 'End salary' }));
    expect(onDecide).toHaveBeenLastCalledWith({ kind: 'end' });
  });

  it('a split that does not total exactly 100 is refused', () => {
    const { onDecide } = renderPrompt({ added: ['d'], keptStores: stores(['a', 'b', 'd']) });
    fireEvent.change(screen.getByLabelText('Mullica Hill share (%)'), { target: { value: '33.33' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save split' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/1 decimal/);
    expect(onDecide).not.toHaveBeenCalled();
  });

  it('no stores left: the salary can only end', () => {
    const { onDecide } = renderPrompt({ removed: ['a', 'b'], keptStores: [] });
    expect(screen.getByText(/no stores left/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save split' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'End salary' }));
    expect(onDecide).toHaveBeenCalledWith({ kind: 'end' });
  });

  it('viewer who cannot change salary: FYI only, profile still saves, salary untouched', () => {
    const { onDecide, onCancel } = renderPrompt({ removed: ['b'], keptStores: stores(['a']), canManage: false });
    expect(screen.getByTestId('salary-admin-needed')).toBeInTheDocument();
    expect(screen.queryByTestId('salary-split-editor')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    expect(onDecide).toHaveBeenCalledWith({ kind: 'keep' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalled();
  });
});

describe('salary prompt when deactivating a salaried person', () => {
  it('explains the salary ends after today and past days stay; Deactivate confirms, Cancel backs out', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<SalaryDeactivateDialog open personName="Gina GM" weeklySalary={1200} today="2026-12-12" onCancel={onCancel} onConfirm={onConfirm} />);
    expect(screen.getByText(/ends the salary after today \(2026-12-12\)/)).toBeInTheDocument();
    expect(screen.getByText(/Days already posted keep what was booked/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    expect(onConfirm).toHaveBeenCalled();
  });
});
