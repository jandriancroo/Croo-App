import { cleanup, render as rtlRender, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';
// The request card now uses react-query (quick approve approver name / schedule refresh).
const render = (ui: ReactElement, options?: Parameters<typeof rtlRender>[1]) =>
  rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>, options);
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';

vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: { id: 'loc1' } }) }));
vi.mock('@/hooks/useLocationWeeklyHours', () => ({ useLocationWeeklyHours: () => ({ data: {} }) }));
vi.mock('@/hooks/useScheduleLaborRules', () => ({ useScheduleLaborRules: () => ({ data: null }) }));
// EmployeeRow now reads canApproveRequests (schedule min/max hours link) via useUserRole, which needs AuthProvider.
vi.mock('@/hooks/useUserRole', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useUserRole')>();
  return { ...orig, useUserRole: () => ({ canApproveRequests: false }) };
});
// ShiftCard is stubbed to expose the conflict flag EmployeeRow hands it (the time-off conflict hatch).
vi.mock('./ShiftCard', () => ({
  ShiftCard: (p: any) => <div data-testid="shift-card" data-timeoff-conflict={String(p.hasTimeOffConflict)}
    data-conflict-types={(p.conflictingTimeOff ?? []).map((r: any) => r.request_type).join(',')} />,
}));

import { EmployeeRow } from './EmployeeRow';
import { TimeOffRequestDetails } from './BlockedDayDetails';
import { SplitBlockedCell } from './availabilityVisuals';
import { ConflictWarningDialog } from './ConflictWarningDialog';
import { toScheduleAvailabilityRequest } from '@/lib/temporaryAvailability';

afterEach(cleanup);

const block = toScheduleAvailabilityRequest({ id: 'a', user_id: 'u1', name: 'Spring Break', start_date: '2027-03-15', end_date: '2027-03-17' });
const timeOff = { id: 't1', user_id: 'u1', request_type: 'unpaid', time_scope: 'full_day', status: 'approved', start_date: '2027-03-19', end_date: null, start_time: null, end_time: null };

function renderRow(availabilityRequests: any[], shifts: any[] = []) {
  const profile = { id: 'u1', full_name: 'Aiden Pounds', profile_photo_url: null, weekly_availability: null };
  return render(
    <MemoryRouter>
      <DndContext>
        <SortableContext items={['u1']}>
          <EmployeeRow profile={profile} shifts={shifts} templates={[]} availabilityRequests={availabilityRequests}
            currentWeekStart={new Date(2027, 2, 15)} isEditable={false} onUpdate={() => {}} />
        </SortableContext>
      </DndContext>
    </MemoryRouter>,
  );
}

describe('schedule shows temporary availability blocks like time off, labeled Availability', () => {
  it('renders one "Availability" cell per blocked day, through the same time-off box', () => {
    const { container } = renderRow([block, timeOff]);
    // Mon 15 - Wed 17 blocked; Fri 19 is regular time off
    expect(screen.getAllByText('Availability')).toHaveLength(3);
    expect(screen.getAllByText('Time Off')).toHaveLength(1);
    expect(container.querySelectorAll('[data-timeoff-box]')).toHaveLength(4);
    expect(screen.queryByText('PENDING')).not.toBeInTheDocument();
  });

  it('a shift scheduled into a block is flagged as a conflict and the cell label gives way (same as full-day time off)', () => {
    const shift = { id: 's1', user_id: 'u1', shift_date: '2027-03-16', start_time: '10:00:00', end_time: '14:00:00', template: null };
    renderRow([block], [shift]);
    expect(screen.getAllByText('Availability')).toHaveLength(2);
    const card = screen.getByTestId('shift-card');
    expect(card).toHaveAttribute('data-timeoff-conflict', 'true');
    expect(card).toHaveAttribute('data-conflict-types', 'temporary_availability');
  });

  it('a shift outside the block is not flagged', () => {
    const shift = { id: 's2', user_id: 'u1', shift_date: '2027-03-18', start_time: '10:00:00', end_time: '14:00:00', template: null };
    renderRow([block], [shift]);
    expect(screen.getByTestId('shift-card')).toHaveAttribute('data-timeoff-conflict', 'false');
  });

  it('details popover: "Availability", block name, full dates with the year, no approval badge', () => {
    render(<TimeOffRequestDetails request={block} />);
    expect(screen.getByText('Availability')).toBeInTheDocument();
    expect(screen.getByText('Spring Break')).toBeInTheDocument();
    expect(screen.getByText('Mar 15, 2027 - Mar 17, 2027')).toBeInTheDocument();
    expect(screen.queryByText('Approved')).not.toBeInTheDocument();
  });

  it('time-off details are unchanged', () => {
    render(<TimeOffRequestDetails request={{ request_type: 'time_off', time_scope: 'multi_day', start_date: '2026-10-09', end_date: '2026-10-12', status: 'approved' }} />);
    expect(screen.getByText('Time Off Request')).toBeInTheDocument();
    expect(screen.getByText('Oct 9 - Oct 12')).toBeInTheDocument();
    expect(screen.getByText('Approved')).toBeInTheDocument();
  });

  it('split cell (weekly limit + block) reads "Availability"; mixed lists keep "Time Off ×n"', () => {
    render(<SplitBlockedCell requests={[block]} />);
    expect(screen.getByText('Availability')).toBeInTheDocument();
    cleanup();
    render(<SplitBlockedCell requests={[block, { ...block, id: 'x' }]} />);
    expect(screen.getByText('Availability ×2')).toBeInTheDocument();
    cleanup();
    render(<SplitBlockedCell requests={[block, timeOff]} />);
    expect(screen.getByText('Time Off ×2')).toBeInTheDocument();
  });

  it('manager warning when scheduling into a block uses the time-off conflict dialog, badged Availability', () => {
    render(<ConflictWarningDialog open onOpenChange={() => {}} onConfirm={() => {}}
      conflicts={[{ employeeName: 'Aiden Pounds', date: '2027-03-16', requestType: block.request_type, timeScope: block.time_scope, status: block.status }]} />);
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/marked themselves unavailable/)).toBeInTheDocument();
    expect(within(dialog).getByText('Availability')).toBeInTheDocument();
    expect(within(dialog).queryByText('Unpaid')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Approved')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Mar 16, 2027')).toBeInTheDocument();
  });

  it('time-off-only conflict dialog copy is unchanged', () => {
    render(<ConflictWarningDialog open onOpenChange={() => {}} onConfirm={() => {}}
      conflicts={[{ employeeName: 'Aiden Pounds', date: '2027-03-19', requestType: 'unpaid', timeScope: 'full_day', status: 'approved' }]} />);
    expect(screen.getByText('The following employee(s) have time off requests for this time period:')).toBeInTheDocument();
    expect(screen.getByText('Unpaid')).toBeInTheDocument();
  });
});
