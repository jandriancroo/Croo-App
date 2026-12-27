import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { LibraryPanel, type ChecklistItem } from './DynamicChecklistCalendar';

function makeItem(idx: number, overrides: Partial<ChecklistItem> = {}): ChecklistItem {
  return {
    id: `item-${idx}`,
    question: `Task ${idx}`,
    item_type: 'confirmation',
    order_index: idx,
    days_of_week: [1],
    repeat_mode: 'weekly',
    repeat_start_date: null,
    repeat_monthly_occurrence: null,
    reference_image_url: null,
    reference_image_urls: [],
    reference_notes: null,
    manager_shift: null,
    options: null,
    forked_from_item_id: null,
    temperature_alert_enabled: false,
    equipment_type: null,
    ...overrides,
  };
}

describe('DynamicChecklistCalendar LibraryPanel', () => {
  it('renders all items inside a scrollable ~10-item container with no pagination and keeps repeat labels visible', () => {
    const items: ChecklistItem[] = Array.from({ length: 18 }, (_, i) => {
      if (i === 0) {
        return makeItem(i, {
          question: 'Parmesan & pepper shakers',
          days_of_week: [1],
          repeat_mode: 'biweekly',
          repeat_start_date: '2026-12-29',
        });
      }
      if (i === 1) {
        return makeItem(i, {
          question: 'Salt & black pepper shakers',
          days_of_week: [2],
          repeat_mode: 'monthly_weekday',
          repeat_monthly_occurrence: 1,
        });
      }
      return makeItem(i);
    });

    render(
      <LibraryPanel
        items={items}
        unusedCount={0}
        onCreate={vi.fn()}
        onEdit={vi.fn()}
        onArchive={vi.fn()}
      />,
    );

    const scrollBox = screen.getByTestId('dynamic-library-scroll');
    expect(scrollBox.className).toContain('overflow-y-auto');
    expect(scrollBox.className).toContain('max-h-[520px]');

    expect(screen.getByText('Parmesan & pepper shakers')).toBeTruthy();
    expect(screen.getByText('Task 17')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /next page|previous page/i })).toBeNull();

    expect(screen.getByText(/Every 2 wks · Dec 29/)).toBeTruthy();
    expect(screen.getByText(/1st of month/)).toBeTruthy();
  });

  it('collapses and hides the library list and expands it back again', () => {
    const items = [makeItem(0, { question: 'Wipe hoods' })];
    render(
      <LibraryPanel
        items={items}
        unusedCount={0}
        onCreate={vi.fn()}
        onEdit={vi.fn()}
        onArchive={vi.fn()}
      />,
    );

    const hideBtn = screen.getByRole('button', { name: /hide library/i });
    expect(hideBtn.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('Wipe hoods')).toBeTruthy();

    fireEvent.click(hideBtn);
    expect(screen.queryByTestId('dynamic-library-scroll')).toBeNull();
    expect(screen.queryByText('Wipe hoods')).toBeNull();

    const showBtn = screen.getByRole('button', { name: /show library/i });
    expect(showBtn.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(showBtn);
    expect(screen.getByTestId('dynamic-library-scroll')).toBeTruthy();
    expect(screen.getByText('Wipe hoods')).toBeTruthy();
  });
});
