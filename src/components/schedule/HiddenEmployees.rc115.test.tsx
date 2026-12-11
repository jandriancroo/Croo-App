import type React from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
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

import { EmployeeHoursPopover } from './EmployeeHoursPopover';
import { HiddenEmployeesPill } from './HiddenEmployeesPill';
import { EmployeeRow } from './EmployeeRow';

afterEach(cleanup);

const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('RC-115 Hide this week — hours popover', () => {
  it('shows "Hide this week" opposite View profile and calls the hide callback', () => {
    const onHide = vi.fn();
    wrap(
      <EmployeeHoursPopover profileId="u1" name="Joey T." scheduled={18.1} min={10} max={30}
        canSetMinMax canViewProfile onViewProfile={() => {}} onHideThisWeek={onHide} />,
    );
    const btn = screen.getByTestId('hide-this-week-button');
    expect(btn).toHaveTextContent('Hide this week');
    expect(screen.getByTestId('view-profile-link')).toBeInTheDocument();
    expect(btn.parentElement?.className).toContain('justify-between');
    fireEvent.click(btn);
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('still shows "Hide this week" when View profile is not available', () => {
    wrap(
      <EmployeeHoursPopover profileId="u1" name="Joey T." scheduled={0} min={null} max={null}
        canSetMinMax={false} canViewProfile={false} onViewProfile={() => {}} onHideThisWeek={() => {}} />,
    );
    expect(screen.getByTestId('hide-this-week-button')).toBeInTheDocument();
    expect(screen.queryByTestId('view-profile-link')).not.toBeInTheDocument();
  });

  it('no callback (e.g. team member view): no Hide button, footer unchanged', () => {
    wrap(
      <EmployeeHoursPopover profileId="u1" name="Joey T." scheduled={18.1} min={10} max={30}
        canSetMinMax canViewProfile onViewProfile={() => {}} />,
    );
    expect(screen.queryByTestId('hide-this-week-button')).not.toBeInTheDocument();
    expect(screen.getByTestId('view-profile-link')).toBeInTheDocument();
  });
});

describe('RC-115 Hide this week — employee row popover', () => {
  it('clicking the name opens the popover; Hide this week calls onHideThisWeek with the employee id and closes it', async () => {
    const onHide = vi.fn();
    render(
      <MemoryRouter>
        <DndContext>
          <SortableContext items={['u1']}>
            <EmployeeRow
              profile={{ id: 'u1', full_name: 'Joey Tapia', profile_photo_url: null, min_weekly_hours: 10, max_weekly_hours: 30 } as any}
              shifts={[]}
              templates={[]}
              availabilityRequests={[]}
              currentWeekStart={new Date(2026, 11, 7)}
              isEditable
              onUpdate={() => {}}
              onHideThisWeek={onHide}
            />
          </SortableContext>
        </DndContext>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('Joey T.'));
    const btn = await screen.findByTestId('hide-this-week-button');
    fireEvent.click(btn);
    expect(onHide).toHaveBeenCalledWith('u1');
    expect(screen.queryByTestId('hide-this-week-button')).not.toBeInTheDocument();
  });
});

describe('RC-115 hidden employees pill', () => {
  it('renders nothing when nobody is hidden', () => {
    wrap(<HiddenEmployeesPill employees={[]} onShow={() => {}} onShowAll={() => {}} />);
    expect(screen.queryByTestId('hidden-employees-pill')).not.toBeInTheDocument();
  });

  it('shows the count, lists hidden employees, and restores one or all', async () => {
    const onShow = vi.fn();
    const onShowAll = vi.fn();
    wrap(
      <HiddenEmployeesPill
        employees={[{ id: 'e1', name: 'Joey Tapia' }, { id: 'e2', name: 'Aidan M.' }]}
        onShow={onShow}
        onShowAll={onShowAll}
      />,
    );
    const pill = screen.getByTestId('hidden-employees-pill');
    expect(pill).toHaveTextContent('2 hidden');
    fireEvent.click(pill);
    expect(await screen.findByText('Joey Tapia')).toBeInTheDocument();
    expect(screen.getByText('Aidan M.')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('show-hidden-e1'));
    expect(onShow).toHaveBeenCalledWith('e1');

    fireEvent.click(screen.getByTestId('show-all-hidden'));
    expect(onShowAll).toHaveBeenCalledTimes(1);
  });
});
