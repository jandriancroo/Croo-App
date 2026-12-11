import type React from 'react';
import { render, cleanup } from '@testing-library/react';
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

import { EmployeeRow } from './EmployeeRow';

afterEach(cleanup);

const profile = { id: 'u1', full_name: 'Aubrey Adams', profile_photo_url: null, min_weekly_hours: null, max_weekly_hours: null };

function renderRow(storeClosures: React.ComponentProps<typeof EmployeeRow>['storeClosures']) {
  return render(
    <MemoryRouter>
      <DndContext>
        <SortableContext items={['u1']}>
          <EmployeeRow
            profile={profile as unknown as React.ComponentProps<typeof EmployeeRow>['profile']}
            shifts={[]}
            templates={[]}
            availabilityRequests={[]}
            currentWeekStart={new Date('2026-11-23T12:00:00')}
            isEditable
            onUpdate={() => {}}
            onNewShift={() => {}}
            storeClosures={storeClosures}
          />
        </SortableContext>
      </DndContext>
    </MemoryRouter>,
  );
}

describe('Schedule closed days (Store Closures)', () => {
  it('no closures: no day is grayed', () => {
    const { container } = renderRow(null);
    expect(container.querySelectorAll('[data-closed-day]')).toHaveLength(0);
  });

  it('Thanksgiving ticked: that one day is grayed but still tappable for a new shift, same as open days', () => {
    const { container } = renderRow({ oneOff: [], holidayKeys: ['thanksgiving'] });
    const closed = container.querySelectorAll('[data-closed-day="true"]');
    expect(closed).toHaveLength(1);
    expect(closed[0].className).toContain('bg-muted/60');
    expect(closed[0].className).toContain('cursor-pointer'); // grayed only, never locked
    const cells = Array.from(container.querySelectorAll('[style*="touch-action"]'));
    const open = cells.filter((c) => !c.hasAttribute('data-closed-day'));
    expect(open.length).toBeGreaterThan(0);
    open.forEach((c) => expect(c.className).toContain('cursor-pointer'));
  });
});
