/**
 * Part 1 (migration 0142): words for how PAYROLL treats breaks at a store. Display only.
 * The math lives in one place, the server (_labor_pair_shifts -> labor_shifts / payroll_hours / export);
 * this just describes the store's settings the same way the server reads them:
 *   - no labor_rules.meal_rule_pay_from, or before it: breaks of unpaid_break_min_minutes (30)+ are unpaid;
 *   - on/after it: breaks of meal_break_duration (blank = 30)+ are meal breaks; they come off paid time
 *     unless "Meal break is paid" is on. Shorter breaks are paid either way.
 */
export interface MealPayRuleInput {
  meal_rule_pay_from?: string | null;
  meal_break_duration?: number | null;
  meal_break_paid?: boolean | null;
  unpaid_break_min_minutes?: number | null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'YYYY-MM-DD' -> 'Dec 21, 2026' with no time-zone shift. */
export function formatPlainDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

export function oldRuleText(r: MealPayRuleInput): string {
  return `Payroll: breaks of ${r.unpaid_break_min_minutes ?? 30}+ min are unpaid.`;
}

function newRuleText(r: MealPayRuleInput): string {
  const len = r.meal_break_duration ?? 30;
  return r.meal_break_paid
    ? `breaks of ${len}+ min are meal breaks and stay paid ("Meal break is paid" is on); shorter breaks are paid.`
    : `breaks of ${len}+ min are meal breaks and come off paid time; shorter breaks are paid.`;
}

/**
 * @param todayIso the store's business date today, 'YYYY-MM-DD' (only decides "from" vs "since" wording).
 */
export function payrollMealRuleText(r: MealPayRuleInput | null | undefined, todayIso: string): string {
  if (!r) return oldRuleText({});
  const from = r.meal_rule_pay_from ? r.meal_rule_pay_from.slice(0, 10) : null;
  if (!from) return oldRuleText(r);
  if (from > todayIso) return `${oldRuleText(r)} From ${formatPlainDate(from)}: ${newRuleText(r)}`;
  return `Payroll (since ${formatPlainDate(from)}): ${newRuleText(r)}`;
}
