
import type React from 'react';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/hooks/useUserRole', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useUserRole')>();
  return { ...orig, useUserRole: () => ({ canApproveRequests: true }) };
});
vi.mock('@/hooks/useLocation', () => ({ useLocation: () => ({ currentLocation: { id: 'loc-sewell', name: 'Sewell' } }) }));
vi.mock('@/hooks/useLocationWeeklyHours', () => ({ useLocationWeeklyHours: () => ({ data: undefined }) }));
vi.mock('@/hooks/useScheduleLaborRules', async (importOriginal) => {
  const orig = await importOriginal<typeof import('@/hooks/useScheduleLaborRules')>();
  // Unpaid 30-min meal on shifts over 5 hrs, so the shared hours helper is exercised.
  return { ...orig, useScheduleLaborRules: () => ({ data: { meal_rule_basis: 'shift_length', meal_break_paid: false, meal_break_hours: 5, meal_break_duration: 30 } }) };
});

import { EmployeeRow } from './EmployeeRow';
import { EmployeeHoursPopover } from './EmployeeHoursPopover';
import { CrossLocationFlagsContext } from './CrossLocationFlag';
import type { CrossLocationFlag } from '@/hooks/useCrossLocationFlags';
import { otherStoreWeekTotals, isGridShiftDraft } from '@/lib/scheduleStoreTotals';

afterEach(cleanup);

const rules = { meal_rule_basis: 'shift_length', meal_break_paid: false, meal_break_hours: 5, meal_break_duration: 30 };

describe('otherStoreWeekTotals', () => {
  const f = (o: Partial<CrossLocationFlag>): CrossLocationFlag => ({
    user_id: 'u1', shift_date: '2026-12-08', location_name: 'Mullica Hill', start_time: '12:00:00', end_time: '18:00:00', is_published: true, ...o,
  });
  it('is empty with no cross-store shifts', () => {
    expect(otherStoreWeekTotals([], 'u1', '2026-12-07', '2026-12-13', rules)).toEqual([]);
  });
  it('sums per store with the paid-hours rule (6.0 -> 5.5 after the meal)', () => {
    const out = otherStoreWeekTotals([f({}), f({ shift_date: '2026-12-09', start_time: '09:00:00', end_time: '13:00:00' })], 'u1', '2026-12-07', '2026-12-13', rules);
    expect(out).toEqual([{ name: 'Mullica Hill', hours: 9.5, pending: false }]);
  });
  it('marks Pending when any shift at that store is a draft; ignores other people and dates outside the week', () => {
    const out = otherStoreWeekTotals(
      [f({}), f({ shift_date: '2026-12-10', is_published: false }), f({ user_id: 'u2' }), f({ shift_date: '2026-12-15' })],
      'u1', '2026-12-07', '2026-12-13', rules,
    );
    expect(out).toEqual([{ name: 'Mullica Hill', hours: 11, pending: true }]);
  });
  it('uses server paid_hours (the OTHER store meal rules), not the viewed store rules', () => {
    // Viewed store deducts a 30-min meal over 5 hrs (6.0 -> 5.5); the other store has no meal rule (paid_hours 6).
    const out = otherStoreWeekTotals([f({ paid_hours: 6 }), f({ shift_date: '2026-12-09', paid_hours: '6.000' })], 'u1', '2026-12-07', '2026-12-13', rules);
    expect(out).toEqual([{ name: 'Mullica Hill', hours: 12, pending: false }]);
    // Other store stricter: 6.0 -> 5.0.
    expect(otherStoreWeekTotals([f({ paid_hours: 5 })], 'u1', '2026-12-07', '2026-12-13', rules)[0].hours).toBe(5);
  });
  it('falls back to the viewed store rules only when paid_hours is missing (0159 not applied)', () => {
    expect(otherStoreWeekTotals([f({})], 'u1', '2026-12-07', '2026-12-13', rules)[0].hours).toBe(5.5);
    expect(otherStoreWeekTotals([f({ paid_hours: null })], 'u1', '2026-12-07', '2026-12-13', rules)[0].hours).toBe(5.5);
  });
  it('uses the grid draft rule for this store', () => {
    const shift = { id: 's1', user_id: 'u1', start_time: '09:00', end_time: '16:00', shift_date: '2026-12-08' };
    expect(isGridShiftDraft(shift, false, null)).toBe(true);
    expect(isGridShiftDraft(shift, true, null)).toBe(false);
    expect(isGridShiftDraft(shift, true, [{ ...shift }])).toBe(false);
    expect(isGridShiftDraft(shift, true, [{ ...shift, end_time: '15:00' }])).toBe(true);
    expect(isGridShiftDraft(shift, true, [{ ...shift, id: 'other' }])).toBe(true);
  });
});

describe('v3 schedule hours card', () => {
  const profile = { id: 'u1', full_name: 'Denise R.', profile_photo_url: null, hourly_wage: 10, min_weekly_hours: 20, max_weekly_hours: 40 };
  // Four 8.5h shifts -> 8.0 paid each = 32.0 hrs at this store.
  const shifts = ['07', '08', '09', '10'].map((d, i) => ({ id: 's' + i, user_id: 'u1', start_time: '09:00:00', end_time: '17:30:00', shift_date: '2026-12-' + d }));
  const mh = (o: Partial<CrossLocationFlag> = {}): CrossLocationFlag => ({
    user_id: 'u1', shift_date: '2026-12-11', location_name: 'Mullica Hill', start_time: '12:00:00', end_time: '18:00:00', is_published: true, ...o,
  });

  function renderRow(flags: CrossLocationFlag[], isPublished = true, rowShifts: unknown[] = shifts) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DndContext>
            <SortableContext items={['u1']}>
              <CrossLocationFlagsContext.Provider value={flags}>
                <EmployeeRow
                  profile={profile as unknown as React.ComponentProps<typeof EmployeeRow>['profile']}
                  shifts={rowShifts as never[]}
                  templates={[]}
                  availabilityRequests={[]}
                  currentWeekStart={new Date('2026-12-07T12:00:00')}
                  isEditable
                  onUpdate={() => {}}
                  isPublished={isPublished}
                  canViewAllWages
                  onOpenProfile={() => {}}
                  onHideThisWeek={() => {}}
                />
              </CrossLocationFlagsContext.Provider>
            </SortableContext>
          </DndContext>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  // The grid keeps one shared "open popup" key across renders; click until the card is showing.
  const openCard = () => {
    for (let i = 0; i < 2 && !screen.queryByTestId('employee-hours-popover'); i++) {
      fireEvent.click(screen.getByRole('button', { name: /Denise/ }));
    }
  };

  it('single store: store list hidden, row line unchanged, removed rows stay gone', () => {
    renderRow([]);
    expect(screen.getByTestId('row-hours').textContent).toBe('32.0 hrs');
    openCard();
    expect(screen.queryByTestId('store-totals-list')).not.toBeInTheDocument();
    expect(screen.queryByTestId('store-total-row')).not.toBeInTheDocument();
    expect(screen.queryByTestId('store-total-pending')).not.toBeInTheDocument();
    expect(screen.queryByText('Min / week')).not.toBeInTheDocument();
    expect(screen.queryByText('Max / week')).not.toBeInTheDocument();
    expect(screen.queryByText(/hrs above min|hrs under max/)).not.toBeInTheDocument();
    expect(screen.getByText('Min 20')).toBeInTheDocument();
    expect(screen.getByText('Max 40')).toBeInTheDocument();
    expect(screen.getByTestId('hours-scheduled-label')).toHaveTextContent('Scheduled 32.0');
    expect(screen.getByTestId('hide-this-week-button')).toBeInTheDocument();
    expect(screen.getByTestId('view-profile-link')).toBeInTheDocument();
  });

  it('two stores: per-store totals, combined bar/pill, row line "N hrs · 2 stores", pay unchanged', () => {
    renderRow([mh({}), mh({ shift_date: '2026-12-12', start_time: '12:00:00', end_time: '18:00:00' }), mh({ shift_date: '2026-12-13', start_time: '10:00:00', end_time: '12:30:00' })]);
    const rowHours = screen.getByTestId('row-hours');
    expect(rowHours.textContent).toBe('45.5 hrs · 2 stores');
    expect(rowHours).toHaveAttribute('data-status', 'red');
    // Pay stays this store only: 32.0 x $10.
    expect(screen.getByText(/\$320\.00/)).toBeInTheDocument();
    openCard();
    const rows = screen.getAllByTestId('store-total-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Sewell');
    expect(rows[0]).toHaveTextContent('32.0 hrs');
    expect(rows[1]).toHaveTextContent('Mullica Hill');
    expect(rows[1]).toHaveTextContent('other store');
    expect(rows[1]).toHaveTextContent('13.5 hrs');
    expect(screen.getByTestId('hours-scheduled-label')).toHaveTextContent('Scheduled 45.5');
    expect(screen.getByText('Over max')).toBeInTheDocument();
    // No per-store shift days or times on the card.
    expect(screen.getByTestId('employee-hours-popover').textContent).not.toMatch(/12:00|Dec 1/);
  });

  it('card and row line use the other store paid_hours for its total and the combined total; pay unchanged', () => {
    // Three other-store shifts; server says the other store pays full hours: 6 + 6 + 2.5 = 14.5 (viewed rules would give 13.5).
    renderRow([
      mh({ paid_hours: 6 }),
      mh({ shift_date: '2026-12-12', paid_hours: 6 }),
      mh({ shift_date: '2026-12-13', start_time: '10:00:00', end_time: '12:30:00', paid_hours: 2.5 }),
    ]);
    expect(screen.getByTestId('row-hours').textContent).toBe('46.5 hrs · 2 stores');
    expect(screen.getByText(/\$320\.00/)).toBeInTheDocument();
    openCard();
    const rows = screen.getAllByTestId('store-total-row');
    expect(rows[0]).toHaveTextContent('32.0 hrs');
    expect(rows[1]).toHaveTextContent('14.5 hrs');
    expect(screen.getByTestId('hours-scheduled-label')).toHaveTextContent('Scheduled 46.5');
  });

  it('draft at the other store shows Pending on that store row', () => {
    renderRow([mh({ shift_date: '2026-12-12', is_published: false })]);
    openCard();
    const rows = screen.getAllByTestId('store-total-row');
    expect(rows[1]).toHaveTextContent('Pending');
    expect(rows[0]).not.toHaveTextContent('Pending');
  });

  it('unpublished week at this store, no other store: list hidden', () => {
    renderRow([], false);
    openCard();
    expect(screen.queryByTestId('store-totals-list')).not.toBeInTheDocument();
  });

  it('unpublished (draft) shifts at this store plus another store: list shows with Pending on this store', () => {
    renderRow([mh({ shift_date: '2026-12-12' })], false);
    openCard();
    const rows = screen.getAllByTestId('store-total-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Pending');
  });

  it('one published + one pending shift at another store shows the list', () => {
    renderRow([mh({ shift_date: '2026-12-12' }), mh({ shift_date: '2026-12-13', is_published: false })]);
    expect(screen.getByTestId('row-hours').textContent).toMatch(/ · 2 stores$/);
    openCard();
    const rows = screen.getAllByTestId('store-total-row');
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveTextContent('Pending');
  });

  it('zero-shift person hides the list and keeps the bar area, pill and footer', () => {
    renderRow([], true, []);
    expect(screen.getByTestId('row-hours').textContent).toBe('0.0 hrs');
    openCard();
    expect(screen.queryByTestId('store-totals-list')).not.toBeInTheDocument();
    expect(screen.getByText('Under min')).toBeInTheDocument();
    expect(screen.getByTestId('hours-range-bar')).toBeInTheDocument();
    expect(screen.getByTestId('hours-scheduled-label')).toHaveTextContent('Scheduled 0.0');
    expect(screen.getByTestId('hide-this-week-button')).toBeInTheDocument();
    expect(screen.getByTestId('view-profile-link')).toBeInTheDocument();
  });

  it('no shifts here but shifts at only one other store: one store, list hidden, no suffix', () => {
    renderRow([mh({ shift_date: '2026-12-12' })], true, []);
    expect(screen.getByTestId('row-hours').textContent).toBe('0.0 hrs');
    openCard();
    expect(screen.queryByTestId('store-totals-list')).not.toBeInTheDocument();
  });

  it('no shifts here but shifts at two other stores: list shows', () => {
    renderRow([mh({ shift_date: '2026-12-12' }), mh({ shift_date: '2026-12-13', location_name: 'Glassboro' })], true, []);
    expect(screen.getByTestId('row-hours').textContent).toMatch(/ · 2 stores$/);
    openCard();
    expect(screen.getAllByTestId('store-total-row')).toHaveLength(3);
  });

  it('popover without storeTotals renders no store list', () => {
    render(
      <MemoryRouter>
        <EmployeeHoursPopover profileId="u1" name="X" scheduled={10} min={5} max={20} canSetMinMax canViewProfile onViewProfile={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.queryByTestId('store-totals-list')).not.toBeInTheDocument();
  });
});
