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
vi.mock('@/hooks/useUserRole', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useUserRole')>();
  return { ...orig, useUserRole: () => ({ canApproveRequests: false }) };
});
vi.mock('./ShiftCard', () => ({
  ShiftCard: (p: any) => <div data-testid="shift-card" data-shift={p.shift.id} data-timeoff-conflict={String(p.hasTimeOffConflict)} />,
}));

import { EmployeeRow } from './EmployeeRow';
import { TimeOffRequestDetails } from './BlockedDayDetails';
import { SplitBlockedCell } from './availabilityVisuals';
import { ConflictWarningDialog } from './ConflictWarningDialog';
import { expandBlockForSchedule, toScheduleAvailabilityRequest, shiftIntersectsTemporaryWindow } from '@/lib/temporaryAvailability';

afterEach(cleanup);

const off = { available: false, blocks: [] };
const day = (...w: Array<[string, string]>) => ({ available: true, blocks: w.map(([start, end]) => ({ start, end })) });
// 2027-03-15 is a Monday. Windows: Mon 8-12, Tue off all day, Wed 9-10 and 17-21.
const base = { id: 'w', user_id: 'u1', name: 'Classes', start_date: '2027-03-15', end_date: '2027-03-26' };
const partialBlock = { ...base, weekly_windows: { monday: day(['08:00', '12:00']), tuesday: off, wednesday: day(['09:00', '10:00'], ['17:00', '21:00']) } };
const fullBlock = { ...base, id: 'f', name: 'Spring Break', end_date: '2027-03-17', weekly_windows: null };

const week = (b: any) => expandBlockForSchedule(b, '2027-03-15', '2027-03-21');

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

describe('expanding a block for the schedule', () => {
  it('a full-day block (NULL windows) is exactly the single multi_day request it always was', () => {
    expect(week(fullBlock)).toEqual([toScheduleAvailabilityRequest(fullBlock)]);
    expect(week({ ...fullBlock, weekly_windows: undefined })).toEqual([toScheduleAvailabilityRequest(fullBlock)]);
    // windows that restrict nothing are also full days
    expect(week({ ...fullBlock, weekly_windows: { monday: day() } })).toHaveLength(1);
  });

  it('a block with windows becomes per-date requests: partial hours, full days off, nothing on free weekdays', () => {
    const r = week(partialBlock);
    expect(r.map((x) => [x.start_date, x.time_scope, x.start_time, x.end_time])).toEqual([
      ['2027-03-15', 'partial_day', '08:00:00', '12:00:00'],
      ['2027-03-16', 'full_day', null, null],
      ['2027-03-17', 'partial_day', '09:00:00', '10:00:00'],
      ['2027-03-17', 'partial_day', '17:00:00', '21:00:00'],
    ]);
    expect(new Set(r.map((x) => x.id)).size).toBe(r.length);
    expect(r.every((x) => x.request_type === 'temporary_availability' && x.notes === 'Classes')).toBe(true);
  });

  it('is limited to the block dates and the weeks asked for', () => {
    expect(expandBlockForSchedule(partialBlock, '2027-03-22', '2027-03-28').map((x) => x.start_date)).toEqual(['2027-03-22', '2027-03-23', '2027-03-24', '2027-03-24']);
    expect(expandBlockForSchedule(partialBlock, '2027-03-29', '2027-04-04')).toEqual([]);
    expect(expandBlockForSchedule(partialBlock, '2027-03-01', '2027-03-14')).toEqual([]);
  });

  it('only partial windows are time-aware when asking "does this shift hit it"', () => {
    const [mon] = week(partialBlock);
    expect(shiftIntersectsTemporaryWindow(mon, { start_time: '10:00:00', end_time: '14:00:00' })).toBe(true);
    expect(shiftIntersectsTemporaryWindow(mon, { start_time: '12:00:00', end_time: '16:00:00' })).toBe(false); // touching
    expect(shiftIntersectsTemporaryWindow(mon, { start_time: '13:00:00', end_time: '17:00:00' })).toBe(false);
    expect(shiftIntersectsTemporaryWindow(mon, { start_time: '06:00:00', end_time: '08:00:00' })).toBe(false);
    expect(shiftIntersectsTemporaryWindow(mon, null)).toBe(true); // unknown times: warn
    expect(shiftIntersectsTemporaryWindow(week(partialBlock)[1], { start_time: '13:00:00', end_time: '17:00:00' })).toBe(true); // day off
    expect(shiftIntersectsTemporaryWindow(toScheduleAvailabilityRequest(fullBlock), { start_time: '13:00:00', end_time: '17:00:00' })).toBe(true);
    // time off (not a temporary block) keeps its existing "any shift that day" behavior
    expect(shiftIntersectsTemporaryWindow({ request_type: 'unpaid', time_scope: 'partial_day', start_time: '08:00:00', end_time: '09:00:00' }, { start_time: '13:00:00', end_time: '17:00:00' })).toBe(true);
  });
});

describe('schedule rendering: partial versus full blocks', () => {
  it('full-day block: "Availability" on every blocked day, no hours', () => {
    renderRow([toScheduleAvailabilityRequest(fullBlock)]);
    expect(screen.getAllByText('Availability')).toHaveLength(3);
    expect(screen.queryByText(/AM|PM/)).not.toBeInTheDocument();
  });

  it('block with windows: the actual blocked hours on those days, "Availability" for a whole day off, nothing on other days', () => {
    const { container } = renderRow(week(partialBlock));
    expect(screen.getByText('8:00 AM - 12:00 PM')).toBeInTheDocument();
    expect(screen.getByText('9:00 AM - 10:00 AM')).toBeInTheDocument();
    expect(screen.getByText('5:00 PM - 9:00 PM')).toBeInTheDocument();
    expect(screen.getAllByText('Availability')).toHaveLength(1); // Tuesday, off all day
    expect(container.querySelectorAll('[data-timeoff-box]')).toHaveLength(4); // Mon, Tue, Wed x2; Thu-Sun nothing
  });

  it('a shift OUTSIDE the blocked hours is not flagged; one that intersects them is', () => {
    const outside = { id: 'out', user_id: 'u1', shift_date: '2027-03-15', start_time: '13:00:00', end_time: '17:00:00', template: null };
    const inside = { id: 'in', user_id: 'u1', shift_date: '2027-03-15', start_time: '10:00:00', end_time: '14:00:00', template: null };
    renderRow(week(partialBlock), [outside]);
    expect(screen.getByTestId('shift-card')).toHaveAttribute('data-timeoff-conflict', 'false');
    cleanup();
    renderRow(week(partialBlock), [inside]);
    expect(screen.getByTestId('shift-card')).toHaveAttribute('data-timeoff-conflict', 'true');
    cleanup();
    // a different weekday the block does not restrict: no flag even at the same hours
    renderRow(week(partialBlock), [{ ...inside, id: 'thu', shift_date: '2027-03-18' }]);
    expect(screen.getByTestId('shift-card')).toHaveAttribute('data-timeoff-conflict', 'false');
  });

  it('a whole day switched off flags any shift that day', () => {
    renderRow(week(partialBlock), [{ id: 'tue', user_id: 'u1', shift_date: '2027-03-16', start_time: '13:00:00', end_time: '17:00:00', template: null }]);
    expect(screen.getByTestId('shift-card')).toHaveAttribute('data-timeoff-conflict', 'true');
  });

  it('details popover for a window shows the hours and the block name', () => {
    render(<TimeOffRequestDetails request={week(partialBlock)[0]} />);
    expect(screen.getByText('Availability')).toBeInTheDocument();
    expect(screen.getByText('8:00 AM - 12:00 PM')).toBeInTheDocument();
    expect(screen.getByText('Classes')).toBeInTheDocument();
  });

  it('split cell with two windows the same day lists the hours instead of a count', () => {
    const wed = week(partialBlock).filter((r) => r.start_date === '2027-03-17');
    render(<SplitBlockedCell requests={wed} />);
    expect(screen.getByText('9:00 AM - 10:00 AM, 5:00 PM - 9:00 PM')).toBeInTheDocument();
  });

  it('manager warning dialog shows the blocked hours in 12-hour time', () => {
    const [mon] = week(partialBlock);
    render(<ConflictWarningDialog open onOpenChange={() => {}} onConfirm={() => {}}
      conflicts={[{ employeeName: 'Aiden Pounds', date: '2027-03-15', requestType: mon.request_type, timeScope: mon.time_scope, status: mon.status, startTime: mon.start_time, endTime: mon.end_time }]} />);
    expect(within(screen.getByRole('alertdialog')).getByText('8:00 AM - 12:00 PM')).toBeInTheDocument();
  });
});
