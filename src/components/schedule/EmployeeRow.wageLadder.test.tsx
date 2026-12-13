import type React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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

import { EmployeeRow } from './EmployeeRow';

afterEach(cleanup);

const shift = (uid: string) => ({ id: 's-' + uid, user_id: uid, shift_date: '2026-12-08', start_time: '09:00', end_time: '17:00', schedule_id: 'sch' });
function renderRow(profile: Record<string, unknown>) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}>
    <MemoryRouter>
      <DndContext>
        <SortableContext items={[String(profile.id)]}>
          <EmployeeRow
            profile={profile as unknown as React.ComponentProps<typeof EmployeeRow>['profile']}
            shifts={[shift(String(profile.id))] as never[]}
            templates={[]}
            availabilityRequests={[]}
            currentWeekStart={new Date('2026-12-07T12:00:00')}
            isEditable={false}
            canViewAllWages
            onUpdate={() => {}}
          />
        </SortableContext>
      </DndContext>
    </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.getByTestId('row-hours').parentElement!.textContent || '';
}
const base = { profile_photo_url: null, min_weekly_hours: null, max_weekly_hours: null };

describe('EmployeeRow weekly $ follows the wage ladder (0144)', () => {
  it('own row: hours + dollars', () => {
    expect(renderRow({ ...base, id: 'me', full_name: 'Me Manager', hourly_wage: 22, wage_visible: true })).toContain('8.0 hrs · $176.00');
  });
  it('lower rank (visible): hours + dollars', () => {
    expect(renderRow({ ...base, id: 'tm', full_name: 'Tom Team', hourly_wage: 20, wage_visible: true })).toContain('8.0 hrs · $160.00');
  });
  it('same rank / higher rank (hidden): hours only — no $, no $15, no "wage missing"', () => {
    for (const id of ['peer-manager', 'admin']) {
      const text = renderRow({ ...base, id, full_name: 'Hidden ' + id, hourly_wage: undefined, wage_visible: false });
      expect(text).toContain('8.0 hrs');
      expect(text).not.toMatch(/\$/);
      expect(text).not.toMatch(/15/);
      expect(text).not.toMatch(/wage missing/i);
      cleanup();
    }
  });
  it('a visible person with no wage still says "wage missing" (unchanged)', () => {
    expect(renderRow({ ...base, id: 'nw', full_name: 'No Wage', hourly_wage: null, wage_visible: true })).toContain('wage missing');
  });
});
