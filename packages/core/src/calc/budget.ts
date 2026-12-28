import { addDays, daysBetween, type ISODate } from '../dates';
import { toMonthly, type Frequency } from '../frequency';
import type { Cents } from '../money';

export const BUDGET_GROUPS = ['fixed', 'variable', 'debt', 'savings', 'investing'] as const;
export type BudgetGroup = (typeof BUDGET_GROUPS)[number];
export const BUDGET_GROUP_LABEL: Record<BudgetGroup, string> = {
  fixed: 'Fixed expenses',
  variable: 'Variable expenses',
  debt: 'Debt payments',
  savings: 'Savings',
  investing: 'Investing',
};

export const DEFAULT_CATEGORIES: { name: string; group: BudgetGroup }[] = [
  { name: 'Rent / Mortgage', group: 'fixed' }, { name: 'Utilities', group: 'fixed' }, { name: 'Internet', group: 'fixed' },
  { name: 'Phone', group: 'fixed' }, { name: 'Insurance', group: 'fixed' }, { name: 'Car payment', group: 'fixed' },
  { name: 'Subscriptions', group: 'fixed' },
  { name: 'Groceries', group: 'variable' }, { name: 'Restaurants', group: 'variable' }, { name: 'Gas', group: 'variable' },
  { name: 'Shopping', group: 'variable' }, { name: 'Entertainment', group: 'variable' }, { name: 'Travel', group: 'variable' },
  { name: 'Personal', group: 'variable' }, { name: 'Medical', group: 'variable' },
  { name: 'Student loans', group: 'debt' }, { name: 'Credit card payments', group: 'debt' }, { name: 'Other loans', group: 'debt' },
  { name: 'Emergency fund', group: 'savings' }, { name: 'Savings', group: 'savings' }, { name: 'House down payment', group: 'savings' },
  { name: 'Roth IRA', group: 'investing' }, { name: 'Brokerage', group: 'investing' },
];

export interface IncomeLike { amountCents: Cents; frequency: Frequency }
export interface CategoryLike { id: string; name: string; group: BudgetGroup; monthlyBudgetCents: Cents | null }
export interface RecurringLike { categoryId: string; amountCents: Cents; frequency: Frequency }
export interface ExpenseLike { categoryId: string | null; occurredOn: ISODate; amountCents: Cents }

export interface CategoryPlan {
  id: string;
  name: string;
  group: BudgetGroup;
  /** Monthly budget if set, otherwise the monthly total of its recurring bills. */
  plannedCents: Cents;
  billsCents: Cents;
  spentCents: Cents;
  /** Spent beyond plan this month (0 if within). */
  overCents: Cents;
  remainingCents: Cents;
}

export interface MonthPlan {
  incomeCents: Cents;
  byGroup: Record<BudgetGroup, Cents>;
  plannedTotalCents: Cents;
  /** Income left after every planned amount: the money you can spend without hurting your goals. */
  discretionaryCents: Cents;
  categories: CategoryPlan[];
  /** Spending this month on things with no plan (uncategorized or $0-planned categories). */
  unplannedSpentCents: Cents;
  overspendCents: Cents;
  /** Discretionary money still safe to spend this month: unplanned spending and overspending come out of it. */
  safeToSpendCents: Cents;
  daysLeftInMonth: number;
  /** Safe-to-spend spread over the weeks left (at least one). */
  weeklyAllowanceCents: Cents;
  monthStart: ISODate;
  monthEnd: ISODate;
}

export function monthBounds(today: ISODate): { start: ISODate; end: ISODate } {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { start: `${y}-${mm}-01`, end: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

export function monthPlan(opts: {
  incomes: IncomeLike[]; categories: CategoryLike[]; recurring: RecurringLike[]; expenses: ExpenseLike[]; today: ISODate;
}): MonthPlan {
  const { start, end } = monthBounds(opts.today);
  const income = opts.incomes.reduce((t, i) => t + toMonthly(i.amountCents, i.frequency), 0);
  const bills = new Map<string, Cents>();
  for (const r of opts.recurring) bills.set(r.categoryId, (bills.get(r.categoryId) ?? 0) + toMonthly(r.amountCents, r.frequency));
  const spent = new Map<string, Cents>();
  let unplanned = 0;
  const known = new Set(opts.categories.map((c) => c.id));
  for (const e of opts.expenses) {
    if (e.occurredOn < start || e.occurredOn > end) continue;
    if (e.categoryId && known.has(e.categoryId)) spent.set(e.categoryId, (spent.get(e.categoryId) ?? 0) + e.amountCents);
    else unplanned += e.amountCents;
  }
  const byGroup = { fixed: 0, variable: 0, debt: 0, savings: 0, investing: 0 } as Record<BudgetGroup, Cents>;
  let over = 0;
  const categories = opts.categories.map((c) => {
    const billsCents = bills.get(c.id) ?? 0;
    const planned = c.monthlyBudgetCents ?? billsCents;
    const s = spent.get(c.id) ?? 0;
    byGroup[c.group] += planned;
    let overCents = Math.max(0, s - planned);
    if (planned === 0) { unplanned += s; overCents = 0; }
    else over += overCents;
    return { id: c.id, name: c.name, group: c.group, plannedCents: planned, billsCents, spentCents: s, overCents, remainingCents: Math.max(0, planned - s) };
  });
  const plannedTotal = Object.values(byGroup).reduce((a, b) => a + b, 0);
  const discretionary = income - plannedTotal;
  const safe = discretionary - unplanned - over;
  const daysLeft = Math.max(1, daysBetween(opts.today, end) + 1);
  const weeks = Math.max(1, Math.ceil(daysLeft / 7));
  return {
    incomeCents: income,
    byGroup,
    plannedTotalCents: plannedTotal,
    discretionaryCents: discretionary,
    categories,
    unplannedSpentCents: unplanned,
    overspendCents: over,
    safeToSpendCents: safe,
    daysLeftInMonth: daysLeft,
    weeklyAllowanceCents: Math.floor(Math.max(0, safe) / weeks),
    monthStart: start,
    monthEnd: end,
  };
}

/** Next occurrence of a recurring date on or after today, stepping by frequency. */
export function nextOccurrence(first: ISODate, frequency: Frequency, today: ISODate): ISODate | null {
  if (frequency === 'none') return first >= today ? first : null;
  let d = first;
  const stepDays: Partial<Record<Frequency, number>> = { weekly: 7, biweekly: 14 };
  const stepMonths: Partial<Record<Frequency, number>> = { monthly: 1, quarterly: 3, annually: 12 };
  for (let i = 0; i < 2000 && d < today; i++) {
    if (stepDays[frequency]) {
      const t = new Date(`${d}T00:00:00Z`);
      t.setUTCDate(t.getUTCDate() + stepDays[frequency]!);
      d = t.toISOString().slice(0, 10);
    } else if (frequency === 'semimonthly') {
      // 1st & 15th style: alternate +14/+16ish by snapping to day 1 or 15 of the next half-month
      const [y, m, day] = d.split('-').map(Number) as [number, number, number];
      d = day < 15 ? `${y}-${String(m).padStart(2, '0')}-15` : (m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`);
    } else {
      const months = stepMonths[frequency]!;
      // keep the original day of month so Jan 31 → Feb 28 → Mar 31 doesn't drift
      const t = new Date(`${d}T00:00:00Z`);
      const firstDay = Number(first.slice(8, 10));
      t.setUTCDate(1);
      t.setUTCMonth(t.getUTCMonth() + months);
      const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
      t.setUTCDate(Math.min(firstDay, last));
      d = t.toISOString().slice(0, 10);
    }
  }
  return d;
}

/**
 * Running total of logged spending through a month: index 0 is day 1. Days after `upTo`
 * (the future, for the current month) are null so a chart line stops at today.
 */
export function cumulativeSpend(expenses: ExpenseLike[], monthStart: ISODate, upTo?: ISODate): (Cents | null)[] {
  const { end } = monthBounds(monthStart);
  const days = daysBetween(monthStart, end) + 1;
  const daily = new Array<number>(days).fill(0);
  for (const e of expenses) {
    if (e.occurredOn < monthStart || e.occurredOn > end) continue;
    daily[daysBetween(monthStart, e.occurredOn)]! += e.amountCents;
  }
  const out: (Cents | null)[] = [];
  let run = 0;
  for (let i = 0; i < days; i++) {
    run += daily[i]!;
    out.push(upTo && addDays(monthStart, i) > upTo ? null : run);
  }
  return out;
}

/**
 * The part of the monthly plan meant to be spent day to day (what logged expenses count against):
 * budgets above what a category's bills already cover, plus unplanned money. Bills, savings and
 * investing transfers are left out because they aren't logged as everyday spending.
 */
export function spendingBudget(plan: MonthPlan): Cents {
  let total = 0;
  for (const c of plan.categories) {
    if (c.group === 'savings' || c.group === 'investing') continue;
    total += Math.max(0, c.plannedCents - c.billsCents);
  }
  return total + Math.max(0, plan.discretionaryCents);
}

/** Every date a recurring bill falls due between two dates (inclusive), soonest first. */
export function billsDueBetween<T extends RecurringLike & { nextDueOn: ISODate | null }>(bills: T[], from: ISODate, to: ISODate): { bill: T; on: ISODate }[] {
  const out: { bill: T; on: ISODate }[] = [];
  for (const b of bills) {
    if (!b.nextDueOn) continue;
    let d = from;
    for (let i = 0; i < 400; i++) {
      const next = nextOccurrence(b.nextDueOn, b.frequency, d);
      if (!next || next > to) break;
      out.push({ bill: b, on: next });
      d = addDays(next, 1);
    }
  }
  return out.sort((a, b) => a.on.localeCompare(b.on));
}
