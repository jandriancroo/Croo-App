import type React from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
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
  return <div data-testid="where">{loc.pathname}{JSON.stringify(loc.state ?? null)}</div>;
}

function renderRow(profile: Record<string, unknown>, shifts: never[] = []) {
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
  it('manager, no min/max: shows "Set min max hours" under the name, linking to /availability', () => {
    roleState.canApproveRequests = true;
    renderRow(aubrey);
    const link = screen.getByTestId('set-min-max-link');
    expect(link).toHaveTextContent('Set min max hours');
    expect(link).toHaveAttribute('href', '/availability');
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

  it('clicking the name opens the hours popover; View profile goes to /users with the person', async () => {
    roleState.canApproveRequests = true;
    renderRow({ ...aubrey, min_weekly_hours: 10, max_weekly_hours: 30 });
    fireEvent.click(screen.getByText('Aubrey A.'));
    const pop = await screen.findByTestId('employee-hours-popover');
    expect(pop).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('view-profile-link'));
    expect(await screen.findByTestId('where')).toHaveTextContent('/users{"viewUserId":"u1"}');
  });

  it('clicking the "Set min max hours" link under the name goes to /availability without opening the popover', async () => {
    roleState.canApproveRequests = true;
    renderRow(aubrey);
    fireEvent.click(screen.getByTestId('set-min-max-link'));
    expect(await screen.findByTestId('where')).toHaveTextContent('/availability');
    expect(screen.queryByTestId('employee-hours-popover')).not.toBeInTheDocument();
  });
});
