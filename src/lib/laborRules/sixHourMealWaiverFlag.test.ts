import { describe, it, expect } from 'vitest';
import { toForm, diffForm, DEFAULT_FORM } from './schema';

describe('six_hour_meal_waiver_flag in labor rules form', () => {
  it('defaults off', () => {
    expect(DEFAULT_FORM.six_hour_meal_waiver_flag).toBe(false);
  });

  it('before 0172 (column missing) an untouched form sends no patch for it', () => {
    const current = toForm({ rule_name: 'CA', meal_break_hours: 5 });
    expect(current.six_hour_meal_waiver_flag).toBe(false);
    expect(diffForm(current, { ...current })).not.toHaveProperty('six_hour_meal_waiver_flag');
  });

  it('turning it on sends only that flag', () => {
    const current = toForm({ rule_name: 'CA', six_hour_meal_waiver_flag: false, meal_waiver_max_hours: null });
    const patch = diffForm(current, { ...current, six_hour_meal_waiver_flag: true });
    expect(patch).toEqual({ six_hour_meal_waiver_flag: true });
  });

  it('reads an enabled store as on', () => {
    expect(toForm({ six_hour_meal_waiver_flag: true }).six_hour_meal_waiver_flag).toBe(true);
  });
});
