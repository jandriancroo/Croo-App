import { describe, expect, it } from 'vitest';
import { formatPlainDate, payrollMealRuleText } from './mealPayRule';

const T = '2026-12-10';
describe('payrollMealRuleText', () => {
  it('no start date: the old rule, whatever the meal settings say', () => {
    expect(payrollMealRuleText({ meal_break_duration: 20, meal_break_paid: true, unpaid_break_min_minutes: 30 }, T))
      .toBe('Payroll: breaks of 30+ min are unpaid.');
    expect(payrollMealRuleText(null, T)).toBe('Payroll: breaks of 30+ min are unpaid.');
  });
  it('future start date: old rule now, new rule from the date', () => {
    expect(payrollMealRuleText({ meal_rule_pay_from: '2026-12-21', meal_break_duration: 20, meal_break_paid: false, unpaid_break_min_minutes: 30 }, T))
      .toBe('Payroll: breaks of 30+ min are unpaid. From Dec 21, 2026: breaks of 20+ min are meal breaks and come off paid time; shorter breaks are paid.');
  });
  it('active start date: paid on vs off; blank length = 30', () => {
    expect(payrollMealRuleText({ meal_rule_pay_from: '2026-12-10', meal_break_duration: null, meal_break_paid: true }, T))
      .toBe('Payroll (since Dec 10, 2026): breaks of 30+ min are meal breaks and stay paid ("Meal break is paid" is on); shorter breaks are paid.');
    expect(payrollMealRuleText({ meal_rule_pay_from: '2026-11-01', meal_break_duration: 25, meal_break_paid: false }, T))
      .toBe('Payroll (since Nov 1, 2026): breaks of 25+ min are meal breaks and come off paid time; shorter breaks are paid.');
  });
  it('formats plain dates without a time-zone shift', () => {
    expect(formatPlainDate('2027-01-01')).toBe('Jan 1, 2027');
  });
});
