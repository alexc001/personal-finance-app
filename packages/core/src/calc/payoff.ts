import { daysBetween, type ISODate } from '../dates';
import type { Cents } from '../money';

/** Whole months from `from` to `to`, rounded up (a partial month counts), never negative. */
export function monthsUntil(from: ISODate, to: ISODate): number {
  const days = daysBetween(from, to);
  if (days <= 0) return 0;
  return Math.max(1, Math.ceil(days / 30.4375));
}

interface PlanInput {
  balanceCents: Cents;
  /** Regular APR in ppm. */
  aprPpm: number;
  /** Months until the target payoff date. */
  months: number;
  /** Optional intro/promo APR and how many of the months it covers. */
  promoPpm?: number | null;
  promoMonths?: number;
}

function simulate(p: PlanInput, payment: number): { remaining: number; interest: number } {
  let bal = p.balanceCents;
  let interest = 0;
  for (let m = 0; m < p.months && bal > 0; m++) {
    const ppm = m < (p.promoMonths ?? 0) && p.promoPpm != null ? p.promoPpm : p.aprPpm;
    const i = bal * (ppm / 1_000_000 / 12);
    interest += i;
    bal = bal + i - payment;
  }
  return { remaining: bal, interest };
}

/**
 * The fixed monthly payment that pays a balance off within `months`, with monthly interest at
 * APR ÷ 12 (and the promo APR for the promo months). Found by bisection, so promos and 0% work
 * without special-case formulas. Servicers accrue daily, so treat the result as a close estimate.
 */
export function requiredMonthlyPayment(p: PlanInput): { paymentCents: Cents; totalInterestCents: Cents; months: number } {
  if (p.balanceCents <= 0) return { paymentCents: 0, totalInterestCents: 0, months: 0 };
  if (p.months <= 0) return { paymentCents: p.balanceCents, totalInterestCents: 0, months: 0 };
  let lo = 0;
  let hi = p.balanceCents * 2 + 1;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (simulate(p, mid).remaining > 0) lo = mid;
    else hi = mid;
  }
  const payment = Math.ceil(hi);
  return { paymentCents: payment, totalInterestCents: Math.round(simulate(p, payment).interest), months: p.months };
}

/** Interest a balance would cost over the next 12 months if it stayed the same, honoring a promo rate until it ends. */
export function interestNext12Months(opts: {
  balanceCents: Cents; aprPpm: number; promoPpm?: number | null; promoEndsOn?: ISODate | null; today: ISODate;
}): Cents {
  const promoMonths = opts.promoEndsOn && opts.promoPpm != null ? Math.min(12, monthsUntil(opts.today, opts.promoEndsOn)) : 0;
  const promoPart = promoMonths * opts.balanceCents * ((opts.promoPpm ?? 0) / 1_000_000 / 12);
  const regularPart = (12 - promoMonths) * opts.balanceCents * (opts.aprPpm / 1_000_000 / 12);
  return Math.round(promoPart + regularPart);
}

/** The rate actually charged today: the promo rate while the promo runs, otherwise the regular one. */
export function effectiveRatePpm(ratePpm: number | null, promoRatePpm: number | null | undefined, promoEndsOn: ISODate | null | undefined, today: ISODate): number {
  if (promoEndsOn && promoRatePpm != null && today <= promoEndsOn) return promoRatePpm;
  return ratePpm ?? 0;
}

/**
 * Paying a fixed amount each month: how many months until it's gone, and the interest along the way
 * (monthly interest at APR ÷ 12). `months` is null when the payment doesn't even cover the interest.
 */
export function payoffWithPayment(balanceCents: Cents, aprPpm: number, paymentCents: Cents, maxMonths = 1200):
  { months: number | null; totalInterestCents: Cents } {
  if (balanceCents <= 0) return { months: 0, totalInterestCents: 0 };
  if (paymentCents <= 0) return { months: null, totalInterestCents: 0 };
  const r = aprPpm / 1_000_000 / 12;
  if (paymentCents <= balanceCents * r) return { months: null, totalInterestCents: 0 };
  let bal = balanceCents;
  let interest = 0;
  let m = 0;
  while (bal > 0.5 && m < maxMonths) {
    const i = bal * r;
    interest += i;
    bal = bal + i - paymentCents;
    m++;
  }
  return { months: m >= maxMonths ? null : m, totalInterestCents: Math.round(interest) };
}

export interface LoanShareInput { id: string; balanceCents: Cents; aprPpm: number }

/**
 * One payment that covers several loans (a servicer like Edfinancial bills them together) split the way
 * servicers generally do: in proportion to each loan's own monthly installment, here the payment that would
 * clear it over the same 10-year term. Higher-rate loans get a bit more than their share of the balance.
 * Cents are exact: the shares always add up to the payment. Your statement shows the servicer's real split.
 */
export function splitLoanPayment(paymentCents: Cents, loans: LoanShareInput[]): Map<string, Cents> {
  const out = new Map<string, Cents>();
  const live = loans.filter((l) => l.balanceCents > 0);
  if (!live.length) return out;
  const n = 120;
  const weight = (l: LoanShareInput) => {
    const r = l.aprPpm / 1_000_000 / 12;
    return r === 0 ? l.balanceCents / n : (l.balanceCents * r) / (1 - (1 + r) ** -n);
  };
  const w = live.map(weight);
  const sum = w.reduce((t, x) => t + x, 0);
  let given = 0;
  live.forEach((l, i) => { const c = Math.floor((paymentCents * w[i]!) / sum); out.set(l.id, c); given += c; });
  // Leftover cents go to the largest installments first.
  const order = live.map((l, i) => ({ id: l.id, w: w[i]! })).sort((a, b) => b.w - a.w);
  for (let i = 0; given < paymentCents; i = (i + 1) % order.length, given++) out.set(order[i]!.id, out.get(order[i]!.id)! + 1);
  return out;
}
