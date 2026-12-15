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
    expect(screen.queryByText(/hrs above min|hrs under max/)).not.toBeInTheDocument();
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

describe('EmployeeHoursPopover RC-165 mobile picker props', () => {
  const rows = [
    { name: 'Mullica Hill', kind: 'this' as const, hours: 16, pending: true },
    { name: 'Sewell', kind: 'other' as const, hours: 16, pending: true },
  ];
  const base = { profileId: 'u1', name: 'Aidan C.', scheduled: 32, min: 40, max: 50, canSetMinMax: true, canViewProfile: true, onViewProfile: () => {} };

  it('desktop default: keeps both rows and the this/other store tags, no heading', () => {
    wrap(<EmployeeHoursPopover {...base} storeTotals={rows} />);
    expect(screen.getAllByTestId('store-total-row')).toHaveLength(2);
    expect(screen.getByText(/this store/)).toBeInTheDocument();
    expect(screen.getByText(/other store/)).toBeInTheDocument();
    expect(screen.queryByTestId('also-scheduled-at-heading')).not.toBeInTheDocument();
  });

  it('mobile picker: hides the current store row and the tags, shows the Also scheduled at heading', () => {
    wrap(<EmployeeHoursPopover {...base} storeTotals={rows} hideCurrentStore hideKindTag />);
    const list = screen.getAllByTestId('store-total-row');
    expect(list).toHaveLength(1);
    expect(list[0]).toHaveAttribute('data-kind', 'other');
    expect(screen.getByText('Sewell')).toBeInTheDocument();
    expect(screen.queryByText('Mullica Hill')).not.toBeInTheDocument();
    expect(screen.queryByText(/other store/)).not.toBeInTheDocument();
    expect(screen.getByTestId('also-scheduled-at-heading')).toHaveTextContent('Also scheduled at');
    expect(screen.getByText('Scheduled 32.0')).toBeInTheDocument();
    expect(screen.getByTestId('store-total-pending')).toBeInTheDocument();
  });
});
