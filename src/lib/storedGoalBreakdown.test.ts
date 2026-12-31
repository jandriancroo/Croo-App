import { describe, expect, it } from 'vitest';
import { storedGoalBreakdown } from '../../supabase/functions/_shared/storedGoal';

describe('storedGoalBreakdown', () => {
  it('keeps guest and pizza counts on each day', () => {
    const days = storedGoalBreakdown('2026-12-28', '2026-12-29', [{ date: '2026-12-28', sales: 100, guestCount: 9, pizzaCount: 7 }], []);
    expect(days[0]).toMatchObject({ date: '2026-12-28', sales: 100, guestCount: 9, pizzaCount: 7 });
    expect(days[1]).toMatchObject({ date: '2026-12-29', sales: 0 });
  });
});
