import { addMonths, type ISODate } from '../dates';
import { toMonthly, type Frequency } from '../frequency';
import type { Cents } from '../money';

export interface ProjectionInput {
  startDate: ISODate;
  initialCents: Cents;
  /** Annual rate in ppm: an APY for savings, or an assumed average return for investments. */
  annualRatePpm: number;
  /** "guaranteed" = stated APY; "estimate" = hypothetical market return (shown with a range). */
  rateKind: 'guaranteed' | 'estimate';
  contributionCents: Cents;
  contributionFrequency: Frequency;
  employerContributionCents: Cents;
  /** Contributions grow by this much each year (e.g. 30 000 ppm = +3%/yr raises). */
  annualIncreasePpm: number;
  years: number;
  /** One-time deposits (+) or withdrawals (−), by month number from the start (1 = end of first month). */
  oneTime: { month: number; amountCents: Cents; label?: string }[];
  /** Optional recurring withdrawal, e.g. retirement income, starting at a given year. */
  withdrawal?: { startYear: number; monthlyCents: Cents } | null;
}

export interface ProjectionPoint {
  month: number;
  date: ISODate;
  balanceCents: Cents;
  /** Cumulative money in: starting balance + your contributions + employer + one-time deposits − withdrawals. */
  contributedCents: Cents;
  employerCents: Cents;
  growthCents: Cents;
}

export interface ProjectionYear {
  year: number;
  date: ISODate;
  endBalanceCents: Cents;
  contributionsCents: Cents;
  employerCents: Cents;
  interestCents: Cents;
  withdrawalsCents: Cents;
}

export interface ProjectionResult {
  points: ProjectionPoint[];
  years: ProjectionYear[];
  finalCents: Cents;
  totalContributedCents: Cents;
  totalEmployerCents: Cents;
  totalInterestCents: Cents;
  totalWithdrawnCents: Cents;
}

/** APY → equivalent monthly rate, so 12 months of compounding reproduces the APY exactly. */
export function monthlyRateFromAnnual(annualPpm: number): number {
  return Math.pow(1 + annualPpm / 1_000_000, 1 / 12) - 1;
}

/**
 * Month-by-month projection. Each month: interest on the opening balance, then that month's
 * contributions (contributions earn from the following month). Contribution frequencies are
 * averaged to a monthly amount. Balances never go below zero.
 */
export function project(input: ProjectionInput): ProjectionResult {
  const r = monthlyRateFromAnnual(input.annualRatePpm);
  const months = Math.max(0, Math.round(input.years * 12));
  const baseYou = toMonthly(input.contributionCents, input.contributionFrequency);
  const baseEmp = toMonthly(input.employerContributionCents, input.contributionFrequency);
  const growth = 1 + input.annualIncreasePpm / 1_000_000;

  let bal = input.initialCents;
  let contributed = input.initialCents;
  let employer = 0;
  let interestTotal = 0;
  let withdrawn = 0;
  const points: ProjectionPoint[] = [{ month: 0, date: input.startDate, balanceCents: bal, contributedCents: contributed, employerCents: 0, growthCents: 0 }];
  const years: ProjectionYear[] = [];
  let yC = 0, yE = 0, yI = 0, yW = 0;

  for (let m = 1; m <= months; m++) {
    const yearIdx = Math.floor((m - 1) / 12);
    const factor = Math.pow(growth, yearIdx);
    const interest = bal * r;
    bal += interest;
    interestTotal += interest;
    yI += interest;

    const withdrawing = input.withdrawal && yearIdx >= input.withdrawal.startYear;
    const you = withdrawing ? 0 : baseYou * factor;
    const emp = withdrawing ? 0 : baseEmp * factor;
    bal += you + emp;
    contributed += you;
    employer += emp;
    yC += you;
    yE += emp;

    for (const o of input.oneTime) {
      if (o.month !== m) continue;
      if (o.amountCents >= 0) { bal += o.amountCents; contributed += o.amountCents; yC += o.amountCents; }
      else { const w = Math.min(bal, -o.amountCents); bal -= w; withdrawn += w; yW += w; contributed -= w; }
    }
    if (withdrawing) {
      const w = Math.min(bal, input.withdrawal!.monthlyCents);
      bal -= w; withdrawn += w; yW += w; contributed -= w;
    }
    bal = Math.max(0, bal);

    const date = addMonths(input.startDate, m);
    points.push({
      month: m, date, balanceCents: Math.round(bal), contributedCents: Math.round(contributed), employerCents: Math.round(employer),
      growthCents: Math.round(bal - contributed - employer),
    });
    if (m % 12 === 0 || m === months) {
      years.push({
        year: Math.ceil(m / 12), date, endBalanceCents: Math.round(bal), contributionsCents: Math.round(yC), employerCents: Math.round(yE),
        interestCents: Math.round(yI), withdrawalsCents: Math.round(yW),
      });
      yC = yE = yI = yW = 0;
    }
  }
  return {
    points,
    years,
    finalCents: Math.round(bal),
    totalContributedCents: Math.round(contributed),
    totalEmployerCents: Math.round(employer),
    totalInterestCents: Math.round(interestTotal),
    totalWithdrawnCents: Math.round(withdrawn),
  };
}

/** For assumed returns: the same plan at a lower and higher rate, to draw an honest range instead of one "certain" line. */
export function projectRange(input: ProjectionInput, spreadPpm: number) {
  const base = project(input);
  if (input.rateKind === 'guaranteed' || spreadPpm <= 0) return { base, low: null, high: null };
  return {
    base,
    low: project({ ...input, annualRatePpm: Math.max(0, input.annualRatePpm - spreadPpm) }),
    high: project({ ...input, annualRatePpm: input.annualRatePpm + spreadPpm }),
  };
}
