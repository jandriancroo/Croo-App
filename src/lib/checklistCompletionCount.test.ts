import { describe, it, expect } from 'vitest';
import { countChecklistCompletion } from './checklistCompletionCount';

describe('countChecklistCompletion with dynamic per-task repeat rules', () => {
  const items = [
    { id: 'hdr', item_type: 'section_header', days_of_week: [1, 2] },
    { id: 'weekly-tue', item_type: 'confirmation', days_of_week: [1], repeat_mode: 'weekly' },
    { id: 'biweekly-tue', item_type: 'confirmation', days_of_week: [1], repeat_mode: 'biweekly', repeat_start_date: '2026-12-29' },
    { id: 'first-wed', item_type: 'confirmation', days_of_week: [2], repeat_mode: 'monthly_weekday', repeat_monthly_occurrence: 1 },
  ];

  it('counts biweekly task only on on-weeks', () => {
    const onWeek = countChecklistCompletion(items, new Set(['weekly-tue']), {
      isDynamic: true,
      currentDay: 1,
      dateStr: '2026-12-29',
    });
    expect(onWeek).toEqual({ expected: 2, completed: 1 });

    const offWeek = countChecklistCompletion(items, new Set(['weekly-tue']), {
      isDynamic: true,
      currentDay: 1,
      dateStr: '2027-01-05',
    });
    expect(offWeek).toEqual({ expected: 1, completed: 1 });
  });

  it('counts monthly weekday task only on the matching occurrence', () => {
    const firstWed = countChecklistCompletion(items, new Set(), {
      isDynamic: true,
      currentDay: 2,
      dateStr: '2027-01-06',
    });
    expect(firstWed).toEqual({ expected: 1, completed: 0 });

    const secondWed = countChecklistCompletion(items, new Set(), {
      isDynamic: true,
      currentDay: 2,
      dateStr: '2027-01-13',
    });
    expect(secondWed).toEqual({ expected: 0, completed: 0 });
  });
});
