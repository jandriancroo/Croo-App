import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EmployeeHoursPopover } from './EmployeeHoursPopover';

afterEach(cleanup);

const wrap = (ui: React.ReactNode) => render(<MemoryRouter>{ui}</MemoryRouter>);

describe('EmployeeHoursPopover', () => {
  it('shows the status pill, the range bar and View profile when set, without the min/max/scheduled stat row', () => {
    const onViewProfile = vi.fn();
    wrap(
      <EmployeeHoursPopover
      profileId="u1"
        name="Alle R."
        scheduled={32.5}
        min={25}
        max={35}
        canSetMinMax
        canViewProfile
                onViewProfile={onViewProfile}
      />,
    );
    expect(screen.getByText('Within range')).toBeInTheDocument();
    expect(screen.queryByText('Min / week')).not.toBeInTheDocument();
    expect(screen.queryByText('Max / week')).not.toBeInTheDocument();
    expect(screen.getByTestId('hours-range-bar')).toBeInTheDocument();
    expect(screen.getByText('7.5 hrs above min · 2.5 hrs under max')).toBeInTheDocument();
    expect(screen.queryByTestId('set-min-max-link')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('view-profile-link'));
    expect(onViewProfile).toHaveBeenCalledTimes(1);
  });

  it('empty state: manager sees the "Set min max hours" link to that person\'s preferences', () => {
    wrap(
      <EmployeeHoursPopover profileId="u1" name="Aubrey A." scheduled={0} min={null} max={null} canSetMinMax canViewProfile onViewProfile={() => {}} />,
    );
    expect(screen.getByText('No min/max set')).toBeInTheDocument();
    const link = screen.getByTestId('set-min-max-link');
    expect(link).toHaveTextContent('Set min max hours');
    expect(link).toHaveAttribute('href', '/availability?prefsUser=u1');
    expect(screen.getByTestId('view-profile-link')).toBeInTheDocument();
  });

  it('empty state: roles that cannot edit others’ availability see no link', () => {
    wrap(
      <EmployeeHoursPopover
      profileId="u1"
        name="Aubrey A."
        scheduled={0}
        min={null}
        max={null}
        canSetMinMax={false}
        canViewProfile
                onViewProfile={() => {}}
      />,
    );
    expect(screen.queryByTestId('set-min-max-link')).not.toBeInTheDocument();
    expect(screen.getByText(/Scheduling Preferences/)).toBeInTheDocument();
  });

  it('shows only the bound that is set', () => {
    wrap(
      <EmployeeHoursPopover profileId="u1" name="X" scheduled={10} min={20} max={null} canSetMinMax canViewProfile onViewProfile={() => {}} />,
    );
    expect(screen.getByText('Under min')).toBeInTheDocument();
    expect(screen.getByText('Min 20')).toBeInTheDocument();
    expect(screen.queryByText(/^Max /)).not.toBeInTheDocument();
  });
});
