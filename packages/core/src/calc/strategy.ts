import { addMonths, type ISODate } from '../dates';
import type { Cents } from '../money';

export type PayoffStrategy = 'avalanche' | 'snowball' | 'minimums';

export interface DebtForPlan {
  id: string;
  name: string;
  balanceCents: Cents;
  aprPpm: number;
  promoPpm?: number | null;
  /** Months the promo still covers from today. */
  promoMonths?: number;
  minPaymentCents: Cents;
}

export interface StrategyResult {
  strategy: PayoffStrategy;
  months: number;
  /** True when the debts are never paid off at these payments (interest ≥ payments). */
  stalled: boolean;
  totalInterestCents: Cents;
  totalPaidCents: Cents;
  payoffDate: ISODate | null;
  /** Remaining total balance at the end of each month (index 0 = today). */
  balances: Cents[];
  /** Month each debt reaches zero, in payoff order. */
  order: { id: string; name: string; month: number; date: ISODate }[];
}

/**
 * Month-by-month payoff: interest accrues (APR ÷ 12, promo rate while it lasts), every debt gets its
 * minimum, and the extra goes to one target: highest rate first (avalanche) or smallest balance first
 * (snowball). When a debt is paid off, its minimum rolls into the extra for the next one.
 * "minimums" pays only the minimums, as the baseline.
 */
export function simulatePayoff(debts: DebtForPlan[], extraMonthlyCents: Cents, strategy: PayoffStrategy, today: ISODate, maxMonths = 600): StrategyResult {
  const live = debts.filter((d) => d.balanceCents > 0).map((d) => ({ ...d, bal: d.balanceCents as number }));
  const budget = live.reduce((t, d) => t + d.minPaymentCents, 0) + (strategy === 'minimums' ? 0 : extraMonthlyCents);
  let interest = 0;
  let paid = 0;
  const balances = [live.reduce((t, d) => t + d.bal, 0)];
  const order: StrategyResult['order'] = [];
  let m = 0;
  while (live.some((d) => d.bal > 0.5) && m < maxMonths) {
    m++;
    for (const d of live) {
      if (d.bal <= 0) continue;
      const ppm = m <= (d.promoMonths ?? 0) && d.promoPpm != null ? d.promoPpm : d.aprPpm;
      const i = d.bal * (ppm / 1_000_000 / 12);
      d.bal += i;
      interest += i;
    }
    let pool = strategy === 'minimums' ? Infinity : budget;
    // 1) minimums
    for (const d of live) {
      if (d.bal <= 0) continue;
      const pay = Math.min(d.bal, d.minPaymentCents, pool);
      d.bal -= pay; paid += pay; pool -= pay;
    }
    // 2) extra (plus freed-up minimums) to the target
    if (strategy !== 'minimums') {
      const targets = live.filter((d) => d.bal > 0.5).sort((a, b) =>
        strategy === 'avalanche' ? b.aprPpm - a.aprPpm || a.bal - b.bal : a.bal - b.bal || b.aprPpm - a.aprPpm);
      for (const d of targets) {
        if (pool <= 0) break;
        const pay = Math.min(d.bal, pool);
        d.bal -= pay; paid += pay; pool -= pay;
      }
    }
    for (const d of live) {
      if (d.bal <= 0.5 && !order.some((o) => o.id === d.id)) {
        d.bal = 0;
        order.push({ id: d.id, name: d.name, month: m, date: addMonths(today, m) });
      }
    }
    balances.push(Math.round(live.reduce((t, d) => t + Math.max(0, d.bal), 0)));
  }
  const stalled = live.some((d) => d.bal > 0.5);
  return {
    strategy, months: m, stalled, totalInterestCents: Math.round(interest), totalPaidCents: Math.round(paid),
    payoffDate: stalled ? null : addMonths(today, m), balances, order,
  };
}

/** When a minimum payment isn't known: interest for the month + 1% of the balance (the common card formula), at least $25. */
export function estimatedMinimum(balanceCents: Cents, aprPpm: number): Cents {
  if (balanceCents <= 0) return 0;
  return Math.min(balanceCents, Math.max(2500, Math.round(balanceCents * (aprPpm / 1_000_000 / 12) + balanceCents * 0.01)));
}
