import type React from 'react';
import { render, screen, cleanup, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { afterEach, describe, expect, it, vi } from 'vitest';

const roleState = { canApproveRequests: true };
vi.mock('@/hooks/useUserRole', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useUserRole')>();
  return { ...orig, useUserRole: () => ({ canApproveRequests: roleState.canApproveRequests }) };
});
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: null }) }));
vi.mock('@/hooks/useLocationWeeklyHours', () => ({ useLocationWeeklyHours: () => ({ data: undefined }) }));
vi.mock('@/hooks/useScheduleLaborRules', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useScheduleLaborRules')>();
  return { ...orig, useScheduleLaborRules: () => ({ data: undefined }) };
});

import { EmployeeRow } from './EmployeeRow';

afterEach(cleanup);

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}{loc.search}</div>;
}

function renderRow(profile: Record<string, unknown>, shifts: never[] = [], onOpenProfile?: (p: unknown) => void) {
  return render(
    <MemoryRouter initialEntries={['/schedule']}>
      <DndContext>
        <SortableContext items={[String(profile.id)]}>
          <Routes>
            <Route
              path="/schedule"
              element={
                <EmployeeRow
                  profile={profile as unknown as React.ComponentProps<typeof EmployeeRow>['profile']}
                  shifts={shifts}
                  templates={[]}
                  availabilityRequests={[]}
                  currentWeekStart={new Date('2026-12-07T12:00:00')}
                  isEditable={false}
                  onUpdate={() => {}}
                  onOpenProfile={onOpenProfile as React.ComponentProps<typeof EmployeeRow>['onOpenProfile']}
                />
              }
            />
            <Route path="*" element={<Where />} />
          </Routes>
        </SortableContext>
      </DndContext>
    </MemoryRouter>,
  );
}

const aubrey = { id: 'u1', full_name: 'Aubrey Adams', profile_photo_url: null, min_weekly_hours: null, max_weekly_hours: null };

describe('EmployeeRow min/max hours', () => {
  it('manager, no min/max: shows "Set min max hours" under the name, linking to that person\'s preferences', () => {
    roleState.canApproveRequests = true;
    renderRow(aubrey);
    const link = screen.getByTestId('set-min-max-link');
    expect(link).toHaveTextContent('Set min max hours');
    expect(link).toHaveAttribute('href', '/availability?prefsUser=u1');
  });

  it('no permission, no min/max: keeps the gray hours placeholder', () => {
    roleState.canApproveRequests = false;
    renderRow(aubrey);
    expect(screen.queryByTestId('set-min-max-link')).not.toBeInTheDocument();
    expect(screen.getByTestId('row-hours')).toHaveAttribute('data-status', 'none');
  });

  it('colors the hours by range (0 scheduled is under a 20 hr min)', () => {
    roleState.canApproveRequests = true;
    renderRow({ ...aubrey, min_weekly_hours: 20, max_weekly_hours: 32 });
    expect(screen.getByTestId('row-hours')).toHaveAttribute('data-status', 'amber');
  });

  it('0 scheduled with min 0 is within range', () => {
    roleState.canApproveRequests = false;
    renderRow({ ...aubrey, min_weekly_hours: 0, max_weekly_hours: 32 });
    expect(screen.getByTestId('row-hours')).toHaveAttribute('data-status', 'green');
  });

  it('clicking the name opens the hours popover; View profile asks the schedule to open the profile overlay, without navigating', async () => {
    roleState.canApproveRequests = true;
    const onOpenProfile = vi.fn();
    renderRow({ ...aubrey, min_weekly_hours: 10, max_weekly_hours: 30 }, [], onOpenProfile);
    fireEvent.click(screen.getByText('Aubrey A.'));
    await screen.findByTestId('employee-hours-popover');
    fireEvent.click(screen.getByTestId('view-profile-link'));
    expect(onOpenProfile).toHaveBeenCalledTimes(1);
    expect(onOpenProfile.mock.calls[0][0]).toMatchObject({ id: 'u1' });
    // Still on the schedule route: nothing navigated to /users.
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();
    // The hours popover closes.
    await waitFor(() => expect(screen.queryByTestId('employee-hours-popover')).not.toBeInTheDocument());
  });

  it('team member / shift manager: the popover opens but has no View profile link (matches /users access)', async () => {
    roleState.canApproveRequests = false;
    renderRow({ ...aubrey, min_weekly_hours: 10, max_weekly_hours: 30 }, [], vi.fn());
    fireEvent.click(screen.getAllByText('Aubrey A.')[0]);
    await screen.findByTestId('employee-hours-popover');
    expect(screen.queryByTestId('view-profile-link')).not.toBeInTheDocument();
  });

  it('manager: the popover shows View profile', async () => {
    roleState.canApproveRequests = true;
    renderRow({ ...aubrey, min_weekly_hours: 10, max_weekly_hours: 30 }, [], vi.fn());
    if (!screen.queryByTestId('employee-hours-popover')) fireEvent.click(screen.getAllByText('Aubrey A.')[0]);
    await screen.findByTestId('employee-hours-popover');
    expect(screen.getByTestId('view-profile-link')).toBeInTheDocument();
  });

  it('clicking the "Set min max hours" link under the name goes to that person\'s preferences without opening the popover', async () => {
    roleState.canApproveRequests = true;
    renderRow(aubrey);
    // First match is the link under the name (the popover may also be open from an earlier test's shared popover store).
    fireEvent.click(screen.getAllByTestId('set-min-max-link')[0]);
    expect(await screen.findByTestId('where')).toHaveTextContent('/availability?prefsUser=u1');
    expect(screen.queryByTestId('employee-hours-popover')).not.toBeInTheDocument();
  });
});
