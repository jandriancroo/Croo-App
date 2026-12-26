import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
let salaryRows: any[] = [];
let userLocs = [{ location_id: 'loc-a' }, { location_id: 'loc-b' }];
function chain(result: any) {
  const c: any = { select: () => c, eq: () => c, or: () => c, order: () => Promise.resolve(result), then: (r: any) => Promise.resolve(result).then(r) };
  return c;
}
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
    from: (table: string) => chain(table === 'employee_salary' ? { data: salaryRows, error: null } : { data: userLocs, error: null }),
  },
}));
const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

import { EditWageDialog } from './EditWageDialog';

afterEach(cleanup);
const TODAY = '2026-12-11';
const locations = [{ id: 'loc-a', name: 'Mullica Hill' }, { id: 'loc-b', name: 'Sewell' }, { id: 'loc-c', name: 'Not theirs' }, { id: 'loc-d', name: 'Glassboro' }];

function renderDialog(over: Partial<React.ComponentProps<typeof EditWageDialog>> = {}) {
  const hourlySave = vi.fn();
  const onOpenChange = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <EditWageDialog
        open
        onOpenChange={onOpenChange}
        user={{ id: 'gm', full_name: 'Gina GM' }}
        today={TODAY}
        locations={locations}
        defaultLocationId="loc-b"
        hourly={{ wage: '18', setWage: vi.fn(), effectiveDate: TODAY, setEffectiveDate: vi.fn(), notes: '', setNotes: vi.fn(), onSave: hourlySave }}
        onCancel={vi.fn()}
        {...over}
      />
    </QueryClientProvider>,
  );
  return { hourlySave, onOpenChange };
}

describe('Team -> Edit Wage: Hourly / Salary toggle', () => {
  beforeEach(() => { rpc.mockReset(); toast.mockReset(); salaryRows = []; userLocs = [{ location_id: 'loc-a' }, { location_id: 'loc-b' }]; });

  it('starts on Hourly for an hourly person; Save Wage uses the existing hourly save and never touches salary', async () => {
    const { hourlySave } = renderDialog();
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Hourly' })).toHaveAttribute('data-state', 'on'));
    expect(screen.getByLabelText('Hourly Wage ($)')).toBeInTheDocument();
    expect(screen.queryByLabelText('Weekly Salary ($)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Wage' }));
    await waitFor(() => expect(hourlySave).toHaveBeenCalled());
    expect(rpc.mock.calls.filter((c) => c[0] !== 'salary_start_bounds')).toHaveLength(0);
  });

  it('Salary: weekly input with yearly hint, start date min today, store picker limited to their stores; saves via the server RPC', async () => {
    rpc.mockResolvedValue({ data: 'new-id', error: null });
    const { onOpenChange } = renderDialog();
    fireEvent.click(await screen.findByRole('radio', { name: 'Salary' }));
    const weekly = screen.getByLabelText('Weekly Salary ($)');
    fireEvent.change(weekly, { target: { value: '1057.69' } });
    expect(screen.getByTestId('salary-yearly')).toHaveTextContent('$54,999.88/year');
    const start = screen.getByLabelText('Start Date') as HTMLInputElement;
    expect(start.min).toBe(TODAY);
    expect(start.value).toBe(TODAY);
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Book to store' })).toHaveTextContent('Sewell'));
    fireEvent.click(screen.getByRole('button', { name: 'Save Salary' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('save_employee_salary', {
      _user_id: 'gm', _weekly_salary: 1057.69, _effective_from: TODAY, _splits: [{ location_id: 'loc-b', percentage: 100 }],
    }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('blocks a past start date and a $0 salary before calling the server', async () => {
    renderDialog();
    fireEvent.click(await screen.findByRole('radio', { name: 'Salary' }));
    fireEvent.change(screen.getByLabelText('Weekly Salary ($)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Salary' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/above \$0/);
    fireEvent.change(screen.getByLabelText('Weekly Salary ($)'), { target: { value: '900' } });
    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2026-12-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Salary' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/today or later/);
    expect(rpc.mock.calls.filter((c) => c[0] !== 'salary_start_bounds')).toHaveLength(0);
  });

  it('a salaried person opens on Salary (prefilled); switching to Hourly ends the salary the day before, then saves the wage', async () => {
    salaryRows = [{ id: 's1', location_id: 'loc-a', weekly_salary: 1200, effective_from: '2026-12-01', effective_to: null }];
    rpc.mockResolvedValue({ data: 1, error: null });
    const save = vi.fn();
    renderDialog({ hourly: { wage: '22', setWage: vi.fn(), effectiveDate: '2026-12-14', setEffectiveDate: vi.fn(), notes: '', setNotes: vi.fn(), onSave: save } });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Salary' })).toHaveAttribute('data-state', 'on'));
    expect((screen.getByLabelText('Weekly Salary ($)') as HTMLInputElement).value).toBe('1200');
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Book to store' })).toHaveTextContent('Mullica Hill'));
    fireEvent.click(screen.getByRole('radio', { name: 'Hourly' }));
    expect(screen.getByTestId('salary-ends-note')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Wage' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('end_employee_salary', { _user_id: 'gm', _last_day: '2026-12-13' }));
    await waitFor(() => expect(save).toHaveBeenCalled()); // then the normal hourly save
    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(save.mock.invocationCallOrder[0]);
  });

  it('switching a salaried person to hourly with a past date is refused (no salary change, no wage save)', async () => {
    salaryRows = [{ id: 's1', location_id: 'loc-a', weekly_salary: 1200, effective_from: '2026-12-01', effective_to: null }];
    const save = vi.fn();
    renderDialog({ hourly: { wage: '22', setWage: vi.fn(), effectiveDate: '2026-12-01', setEffectiveDate: vi.fn(), notes: '', setNotes: vi.fn(), onSave: save } });
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Salary' })).toHaveAttribute('data-state', 'on'));
    fireEvent.click(screen.getByRole('radio', { name: 'Hourly' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Wage' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/today or later/);
    expect(rpc.mock.calls.filter((c) => c[0] !== 'salary_start_bounds')).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
  });

  it('Split between stores: even 33.3 / 33.3 / 33.4 by default, typing one store auto-fills the rest, saves the split', async () => {
    userLocs = [{ location_id: 'loc-a' }, { location_id: 'loc-b' }, { location_id: 'loc-d' }];
    rpc.mockResolvedValue({ data: 'new-id', error: null });
    renderDialog();
    fireEvent.click(await screen.findByRole('radio', { name: 'Salary' }));
    fireEvent.change(screen.getByLabelText('Weekly Salary ($)'), { target: { value: '1000' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: /Split between stores/ }));
    const share = (name: string) => screen.getByLabelText(`${name} share (%)`) as HTMLInputElement;
    expect([share('Mullica Hill').value, share('Sewell').value, share('Glassboro').value]).toEqual(['33.3', '33.3', '33.4']);
    expect(screen.queryByLabelText('Not theirs share (%)')).not.toBeInTheDocument(); // only their stores
    expect(screen.getByTestId('salary-split-total')).toHaveTextContent('100%');
    fireEvent.change(share('Mullica Hill'), { target: { value: '50.5' } });
    expect([share('Mullica Hill').value, share('Sewell').value, share('Glassboro').value]).toEqual(['50.5', '24.7', '24.8']);
    expect(screen.getByText('$505.00/week')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Salary' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('save_employee_salary', {
      _user_id: 'gm', _weekly_salary: 1000, _effective_from: TODAY,
      _splits: [{ location_id: 'loc-a', percentage: 50.5 }, { location_id: 'loc-b', percentage: 24.7 }, { location_id: 'loc-d', percentage: 24.8 }],
    }));
  });

  it('a split that is not exactly 100% (or has a 0% store) is refused before calling the server', async () => {
    userLocs = [{ location_id: 'loc-a' }, { location_id: 'loc-b' }, { location_id: 'loc-d' }];
    renderDialog();
    fireEvent.click(await screen.findByRole('radio', { name: 'Salary' }));
    fireEvent.change(screen.getByLabelText('Weekly Salary ($)'), { target: { value: '1000' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: /Split between stores/ }));
    fireEvent.change(screen.getByLabelText('Sewell share (%)'), { target: { value: '100' } }); // others auto-fill to 0
    expect(screen.getByTestId('salary-split-error')).toHaveTextContent(/more than 0%/);
    fireEvent.click(screen.getByRole('button', { name: 'Save Salary' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/more than 0%/);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Split salary to Glassboro' })); // untick -> re-divides evenly
    expect((screen.getByLabelText('Mullica Hill share (%)') as HTMLInputElement).value).toBe('50');
    fireEvent.change(screen.getByLabelText('Mullica Hill share (%)'), { target: { value: '33.33' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Salary' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/1 decimal/);
    expect(rpc.mock.calls.filter((c) => c[0] !== 'salary_start_bounds')).toHaveLength(0);
  });

  it('someone already split opens with the split ticked and their shares filled in', async () => {
    userLocs = [{ location_id: 'loc-a' }, { location_id: 'loc-b' }, { location_id: 'loc-d' }];
    salaryRows = [{ id: 's1', location_id: 'loc-a', weekly_salary: 1200, effective_from: '2026-12-01', effective_to: null,
      employee_salary_split: [{ location_id: 'loc-a', percentage: '60.00' }, { location_id: 'loc-d', percentage: '40.00' }] }];
    renderDialog();
    await waitFor(() => expect(screen.getByRole('checkbox', { name: /Split between stores/ })).toHaveAttribute('data-state', 'checked'));
    expect((screen.getByLabelText('Mullica Hill share (%)') as HTMLInputElement).value).toBe('60');
    expect((screen.getByLabelText('Glassboro share (%)') as HTMLInputElement).value).toBe('40');
    expect(screen.getByRole('checkbox', { name: 'Split salary to Sewell' })).toHaveAttribute('data-state', 'unchecked');
  });
});

describe('Team -> Edit Wage: first-time salary backdating (#10)', () => {
  beforeEach(() => { rpc.mockReset(); toast.mockReset(); salaryRows = []; userLocs = [{ location_id: 'loc-a' }, { location_id: 'loc-b' }]; });

  it('lets a first-time salary start on the current open pay period start and shows that earliest date', async () => {
    rpc.mockImplementation(async (fn: string) => fn === 'salary_start_bounds'
      ? { data: { earliest: '2026-12-07', first_time: true, period_open: true, today: TODAY }, error: null }
      : { data: 'new-id', error: null });
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: 'Salary' }));
    await waitFor(() => expect((screen.getByLabelText('Start Date') as HTMLInputElement).min).toBe('2026-12-07'));
    expect(screen.getByTestId('salary-earliest')).toHaveTextContent(/Earliest allowed date: Dec 7, 2026/);
    expect((screen.getByLabelText('Start Date') as HTMLInputElement).value).toBe(TODAY);
    fireEvent.change(screen.getByLabelText('Weekly Salary ($)'), { target: { value: '900' } });
    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2026-12-07' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Salary' }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith('save_employee_salary', expect.objectContaining({ _effective_from: '2026-12-07' })));
  });

  it('refuses a start before the earliest allowed date', async () => {
    rpc.mockImplementation(async (fn: string) => fn === 'salary_start_bounds'
      ? { data: { earliest: '2026-12-07', first_time: true, period_open: true, today: TODAY }, error: null }
      : { data: 'new-id', error: null });
    renderDialog();
    fireEvent.click(screen.getByRole('radio', { name: 'Salary' }));
    await waitFor(() => expect((screen.getByLabelText('Start Date') as HTMLInputElement).min).toBe('2026-12-07'));
    fireEvent.change(screen.getByLabelText('Weekly Salary ($)'), { target: { value: '900' } });
    fireEvent.change(screen.getByLabelText('Start Date'), { target: { value: '2026-12-06' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Salary' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/start of the current pay period/);
    expect(rpc.mock.calls.filter((c) => c[0] === 'save_employee_salary')).toHaveLength(0);
  });
});
