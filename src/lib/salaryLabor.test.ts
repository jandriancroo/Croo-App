import { describe, expect, it } from 'vitest';
import { addSalaryToWeekPay, indexSalaryLabor, isSalariedOn, salaryDollarsOn, salaryFormError, shiftDate, yearlyFromWeekly, EMPTY_SALARY_INDEX } from './salaryLabor';
import { weekLaborCost } from '@/utils/laborCost';
import { formatLaborPercent, NO_LABOR_PERCENT } from './storeClosures';

const rows = [
  { labor_date: '2026-12-14', salary_dollars: 175, salaried_user_ids: ['gm'] },
  { labor_date: '2026-12-15', salary_dollars: 0, salaried_user_ids: ['gm'] }, // closed day: server posts $0
  { labor_date: '2026-12-16', salary_dollars: 175, salaried_user_ids: ['gm'] },
];

describe('salary client helpers (server does the math)', () => {
  it('indexes the server rows and answers who is salaried on a day', () => {
    const idx = indexSalaryLabor(rows);
    expect(isSalariedOn(idx, 'gm', '2026-12-14')).toBe(true);
    expect(isSalariedOn(idx, 'tm', '2026-12-14')).toBe(false);
    expect(isSalariedOn(idx, 'gm', '2026-12-20')).toBe(false);
    expect(salaryDollarsOn(idx, '2026-12-15')).toBe(0);
    expect(salaryDollarsOn(idx, '2026-12-16')).toBe(175);
  });

  it('adds server salary dollars per day, including days nobody is scheduled; no rows = same object', () => {
    const pay = weekLaborCost([
      { user_id: 'tm', shift_date: '2026-12-14', start_time: '09:00', end_time: '17:00', wage: 20 },
      { user_id: 'gm', shift_date: '2026-12-14', start_time: '09:00', end_time: '17:00', wage: 0 },
    ], null);
    expect(addSalaryToWeekPay(pay, EMPTY_SALARY_INDEX)).toBe(pay);
    const out = addSalaryToWeekPay(pay, indexSalaryLabor(rows));
    expect(out.days).toEqual([
      { date: '2026-12-14', hours: 16, cost: 160 + 175 },
      { date: '2026-12-16', hours: 0, cost: 175 },
    ]);
    expect(out.total_cost).toBe(160 + 350);
    expect(out.people).toBe(pay.people);
  });

  it('closed day with no sales shows a dash; an open salary day with no sales also dashes, with sales shows %', () => {
    const out = addSalaryToWeekPay(weekLaborCost([], null), indexSalaryLabor(rows));
    const cost = (d: string) => out.days.find((x) => x.date === d)?.cost ?? 0;
    expect(formatLaborPercent(cost('2026-12-15') / 1, 0)).toBe(NO_LABOR_PERCENT);
    expect(formatLaborPercent(null, 0)).toBe(NO_LABOR_PERCENT);
    expect(formatLaborPercent((cost('2026-12-16') / 1000) * 100, 1000)).toBe('17.5%');
  });

  it('form rules: weekly above $0, start today or later, a store picked', () => {
    const base = { weekly: '1057.69', startDate: '2026-12-11', today: '2026-12-11', locationId: 'loc' };
    expect(salaryFormError(base)).toBeNull();
    expect(salaryFormError({ ...base, weekly: '' })).toMatch(/above \$0/);
    expect(salaryFormError({ ...base, weekly: '0' })).toMatch(/above \$0/);
    expect(salaryFormError({ ...base, weekly: '200000' })).toMatch(/too high/);
    expect(salaryFormError({ ...base, startDate: '2026-12-10' })).toMatch(/today or later/);
    expect(salaryFormError({ ...base, locationId: null })).toMatch(/store/);
    // #10: a first-time salary may go back to the current open pay period start.
    expect(salaryFormError({ ...base, startDate: '2026-12-07', earliestStart: '2026-12-07' })).toBeNull();
    expect(salaryFormError({ ...base, startDate: '2026-12-06', earliestStart: '2026-12-07' })).toMatch(/start of the current pay period/);
    expect(salaryFormError({ ...base, startDate: '2026-12-10', earliestStart: '2026-12-11' })).toMatch(/today or later/);
    expect(yearlyFromWeekly(1057.69)).toBe(54999.88);
    expect(shiftDate('2026-12-01', -1)).toBe('2026-11-30');
  });
});
