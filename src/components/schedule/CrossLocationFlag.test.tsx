import React from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useUserRole', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useUserRole')>();
  return { ...orig, useUserRole: () => ({ canApproveRequests: true }) };
});
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: null }) }));
vi.mock('@/hooks/useLocationWeeklyHours', () => ({ useLocationWeeklyHours: () => ({ data: undefined }) }));
vi.mock('@/hooks/useScheduleLaborRules', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useScheduleLaborRules')>();
  return { ...orig, useScheduleLaborRules: () => ({ data: undefined }) };
});

import { flagLabel, shortClock, shiftOverlapsFlag, crossLocationConflicts, type CrossLocationFlag } from '@/hooks/useCrossLocationFlags';
import { CrossLocationFlagsContext } from './CrossLocationFlag';
import { ConflictWarningDialog } from './ConflictWarningDialog';
import { EmployeeRow } from './EmployeeRow';

afterEach(cleanup);

const pub: CrossLocationFlag = { user_id: 'u1', shift_date: '2026-11-23', location_name: 'Mullica Hill', start_time: '12:00:00', end_time: '18:00:00', is_published: true };
const draft: CrossLocationFlag = { ...pub, shift_date: '2026-11-24', is_published: false };

describe('cross-store flag labels and overlap', () => {
  it('grid label reads store + short times', () => {
    expect(flagLabel(pub)).toBe('Mullica Hill 12–6');
    expect(flagLabel({ ...pub, start_time: '09:30:00', end_time: '14:00:00' })).toBe('Mullica Hill 9:30–2');
    expect(shortClock('12:00:00')).toBe('12:00p');
    expect(shortClock('18:00:00')).toBe('6:00p');
  });

  it('warns only when the new shift overlaps the other-store shift', () => {
    expect(shiftOverlapsFlag('2026-11-23', '13:00', '15:00', pub)).toBe(true);
    expect(shiftOverlapsFlag('2026-11-23', '18:00', '21:00', pub)).toBe(false);
    expect(shiftOverlapsFlag('2026-11-24', '13:00', '15:00', pub)).toBe(false);
    const overnight = { ...pub, start_time: '22:00:00', end_time: '02:00:00' };
    expect(shiftOverlapsFlag('2026-11-24', '01:00', '05:00', overnight)).toBe(true);
  });

  it('conflict rows carry store, date, time and published state, only for that employee', () => {
    const rows = crossLocationConflicts([pub, { ...draft, user_id: 'u2' }], 'u1', ['2026-11-23'], { start_time: '10:00', end_time: '14:00' }, 'Denise R.');
    expect(rows).toEqual([{ kind: 'cross_location', employeeName: 'Denise R.', date: '2026-11-23', locationName: 'Mullica Hill', startTime: '12:00:00', endTime: '18:00:00', isPublished: true }]);
  });
});

describe('cross-store warning dialog (reuses Scheduling Conflict Detected)', () => {
  it('names the store, date and time with Cancel / Schedule Anyway', () => {
    render(<ConflictWarningDialog open onOpenChange={() => {}} onConfirm={() => {}} conflicts={[{ kind: 'cross_location', employeeName: 'Denise R.', date: '2026-12-22', requestType: 'cross_location', timeScope: 'partial_day', status: 'approved', locationName: 'Mullica Hill', startTime: '12:00:00', endTime: '18:00:00', isPublished: true }]} />);
    expect(screen.getByText('Scheduling Conflict Detected')).toBeInTheDocument();
    expect(screen.getByText('Mullica Hill')).toBeInTheDocument();
    expect(screen.getByText('Dec 22, 2026')).toBeInTheDocument();
    expect(screen.getByText('12:00 PM - 6:00 PM')).toBeInTheDocument();
    expect(screen.getByText('Published')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Schedule Anyway' })).toBeInTheDocument();
  });

  it('time-off conflicts keep their existing wording', () => {
    render(<ConflictWarningDialog open onOpenChange={() => {}} onConfirm={() => {}} conflicts={[{ employeeName: 'A', date: '2026-12-22', requestType: 'unpaid', timeScope: 'full_day', status: 'approved' }]} />);
    expect(screen.getByText('The following employee(s) have time off requests for this time period:')).toBeInTheDocument();
  });
});

describe('cross-store flag on the desktop grid', () => {
  const profile = { id: 'u1', full_name: 'Denise R.', profile_photo_url: null, min_weekly_hours: null, max_weekly_hours: null };
  const templates = [{ id: 't1', template_name: 'Opening', position: 'Opening', start_time: '08:00', end_time: '16:00', color: null }];

  function renderRow(flags: CrossLocationFlag[]) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DndContext>
            <SortableContext items={['u1']}>
              <CrossLocationFlagsContext.Provider value={flags}>
                <EmployeeRow
                  profile={profile as unknown as React.ComponentProps<typeof EmployeeRow>['profile']}
                  shifts={[]}
                  templates={templates as unknown as React.ComponentProps<typeof EmployeeRow>['templates']}
                  availabilityRequests={[]}
                  currentWeekStart={new Date('2026-11-23T12:00:00')}
                  isEditable
                  onUpdate={() => {}}
                  onSmartTap={() => {}}
                  onNewShift={() => {}}
                />
              </CrossLocationFlagsContext.Provider>
            </SortableContext>
          </DndContext>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }

  it('shows published and pending flags on the right days only', () => {
    const { container } = renderRow([pub, draft, { ...pub, user_id: 'other' }]);
    const boxes = container.querySelectorAll('[data-crossloc-box]');
    expect(boxes).toHaveLength(2);
    expect(boxes[0].textContent).toBe('Mullica Hill 12–6');
    expect(boxes[1].textContent).toBe('Mullica Hill 12–6PENDING');
  });

  it('tap 1 opens the details card; clicks inside the card do not open Smart Tap; tap 2 opens Smart Tap', async () => {
    const { container } = renderRow([draft]);
    const box = () => container.querySelector('[data-crossloc-box]') as HTMLElement;
    fireEvent.click(box());
    await waitFor(() => expect(document.querySelector('[data-crossloc-card]')).not.toBeNull());
    const card = document.querySelector('[data-crossloc-card]') as HTMLElement;
    expect(card.textContent).toContain('Mullica Hill');
    expect(card.textContent).toContain('Shift 12:00p – 6:00p');
    expect(card.textContent).toContain('Pending');
    expect(card.textContent).toContain('Tap again to schedule anyway');

    fireEvent.pointerDown(card);
    fireEvent.mouseDown(card);
    fireEvent.touchStart(card);
    fireEvent.click(card);
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText('Opening')).toBeNull();
    expect(document.querySelector('[data-crossloc-card]')).not.toBeNull();

    fireEvent.click(box());
    await waitFor(() => expect(screen.queryByText('Opening')).not.toBeNull());
  });
});
