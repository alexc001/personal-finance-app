import type { AccountCategory, AccountClass } from '../catalog';
import { addDays, addMonths, type ISODate } from '../dates';
import { toMonthly, type Frequency } from '../frequency';
import type { Cents } from '../money';
import { compareSnapshotsDesc, type SnapshotLike } from './history';
import { monthBounds, nextOccurrence, type BudgetGroup } from './budget';

/** Last day of each month from `from` through `to`, plus `to` itself if it isn't a month end. */
export function monthEnds(from: ISODate, to: ISODate): ISODate[] {
  const out: ISODate[] = [];
  let m = monthBounds(from).start;
  while (m <= to) {
    const end = monthBounds(m).end;
    out.push(end > to ? to : end);
    m = addMonths(m, 1);
  }
  return out;
}

export interface CategoryPoint {
  date: ISODate;
  cash: Cents; investment: Cents; retirement: Cents; other: Cents; debt: Cents;
  assets: Cents; netWorth: Cents;
  /** Investment + retirement accounts that have money-put-in figures on this date. */
  investedValue: Cents; investedIn: Cents;
}

type SnapWithBasis = SnapshotLike & { contributedCents?: Cents | null; employerContributedCents?: Cents | null };

/** Balances by category on each date (latest entry on or before it), for composition and growth charts. */
export function seriesByCategory(
  accounts: { id: string; class: AccountClass; category: AccountCategory }[],
  snapshots: SnapWithBasis[],
  dates: ISODate[],
): CategoryPoint[] {
  const by = new Map<string, SnapWithBasis[]>();
  for (const s of [...snapshots].sort(compareSnapshotsDesc)) {
    const l = by.get(s.accountId);
    if (l) l.push(s); else by.set(s.accountId, [s]);
  }
  return dates.map((date) => {
    const p: CategoryPoint = { date, cash: 0, investment: 0, retirement: 0, other: 0, debt: 0, assets: 0, netWorth: 0, investedValue: 0, investedIn: 0 };
    for (const a of accounts) {
      const s = by.get(a.id)?.find((x) => x.asOf <= date);
      if (!s) continue;
      const bal = s.balanceCents;
      if (a.category === 'cash') p.cash += bal;
      else if (a.category === 'investment') p.investment += bal;
      else if (a.category === 'retirement') p.retirement += bal;
      else if (a.category === 'debt') p.debt += bal;
      else p.other += bal;
      if ((a.category === 'investment' || a.category === 'retirement') && (s.contributedCents != null || s.employerContributedCents != null)) {
        p.investedValue += bal;
        p.investedIn += (s.contributedCents ?? 0) + (s.employerContributedCents ?? 0);
      }
    }
    p.assets = p.cash + p.investment + p.retirement + p.other;
    p.netWorth = p.assets - p.debt;
    return p;
  });
}

/** How many times a schedule lands inside [start, end]. Without a known date, falls back to the monthly average. */
export function occurrencesBetween(first: ISODate | null, freq: Frequency, start: ISODate, end: ISODate): number | null {
  if (!first || freq === 'none') return null;
  let n = 0;
  let d = nextOccurrence(first, freq, start);
  for (let i = 0; d && d <= end && i < 100; i++) {
    n++;
    d = nextOccurrence(first, freq, addDays(d, 1));
  }
  return n;
}

export interface CashFlowMonth {
  month: string; // YYYY-MM
  start: ISODate;
  incomeCents: Cents;
  /** Planned outflows: bills by group plus budgets for categories without bills. */
  outflowCents: Cents;
  savingsCents: Cents;
  leftCents: Cents;
  paychecks: number | null;
}

/**
 * Next N months of planned cash flow. Paychecks and bills with a known date are counted by actual
 * occurrence, so a biweekly paycheck shows up three times in some months.
 */
export function projectCashFlow(opts: {
  incomes: { amountCents: Cents; frequency: Frequency; nextPayOn: ISODate | null }[];
  recurring: { categoryId: string; amountCents: Cents; frequency: Frequency; nextDueOn: ISODate | null }[];
  categories: { id: string; group: BudgetGroup; monthlyBudgetCents: Cents | null }[];
  today: ISODate;
  months: number;
}): CashFlowMonth[] {
  const groupOf = new Map(opts.categories.map((c) => [c.id, c.group]));
  const hasBills = new Set(opts.recurring.map((r) => r.categoryId));
  const out: CashFlowMonth[] = [];
  for (let i = 0; i < opts.months; i++) {
    // Starts with next month: the current month is already under way and is covered by the Budget page.
    const { start, end } = monthBounds(addMonths(monthBounds(opts.today).start, i + 1));
    let income = 0;
    let paychecks: number | null = 0;
    for (const inc of opts.incomes) {
      const n = occurrencesBetween(inc.nextPayOn, inc.frequency, start, end);
      income += n == null ? toMonthly(inc.amountCents, inc.frequency) : n * inc.amountCents;
      paychecks = n == null || paychecks == null ? null : paychecks + n;
    }
    let out_ = 0;
    let savings = 0;
    for (const r of opts.recurring) {
      const n = occurrencesBetween(r.nextDueOn, r.frequency, start, end);
      const amt = n == null ? toMonthly(r.amountCents, r.frequency) : n * r.amountCents;
      out_ += amt;
      const g = groupOf.get(r.categoryId);
      if (g === 'savings' || g === 'investing') savings += amt;
    }
    for (const c of opts.categories) {
      if (c.monthlyBudgetCents == null || hasBills.has(c.id)) continue;
      out_ += c.monthlyBudgetCents;
      if (c.group === 'savings' || c.group === 'investing') savings += c.monthlyBudgetCents;
    }
    out.push({ month: start.slice(0, 7), start, incomeCents: income, outflowCents: out_, savingsCents: savings, leftCents: income - out_, paychecks });
  }
  return out;
}
