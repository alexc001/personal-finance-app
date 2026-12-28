import type { AccountCategory, AccountClass, RateKind } from '../catalog';
import { daysBetween, type ISODate } from '../dates';
import { toMonthly, type Frequency } from '../frequency';
import type { Cents } from '../money';
import { dailyInterest, simpleAnnualGrowth } from './interest';
import { effectiveRatePpm } from './payoff';

/** The minimum an account needs for portfolio math. Built by joining an account with its type. */
export interface AccountForCalc {
  id: string;
  class: AccountClass;
  category: AccountCategory;
  rateKind: RateKind;
  dayCount: number;
  balanceCents: Cents;
  balanceAsOf: ISODate | null;
  ratePpm: number | null;
  contributionCents: Cents;
  contributionFrequency: Frequency;
  employerContributionCents: Cents;
  /** Money put in to date, for investment/retirement accounts. */
  contributedCents?: Cents | null;
  employerContributedCents?: Cents | null;
  /** Credit cards only. */
  creditLimitCents?: Cents | null;
  promoRatePpm?: number | null;
  promoEndsOn?: ISODate | null;
  annualFeeCents?: Cents | null;
  monthlyFeeCents?: Cents | null;
}

export interface Summary {
  totalAssetsCents: Cents;
  cashCents: Cents;
  investmentsCents: Cents;
  retirementCents: Cents;
  otherAssetsCents: Cents;
  totalDebtCents: Cents;
  netWorthCents: Cents;
  /** Your contributions plus employer contributions, averaged per month. */
  monthlyContributionsCents: Cents;
  monthlyEmployerCents: Cents;
  /** One year of stated APY on today's cash balances. Rates can change, but these are not market bets. */
  guaranteedAnnualInterestCents: Cents;
  /** One year of the returns you assumed on investments. An estimate, never a promise. */
  expectedAnnualGrowthCents: Cents;
  /** Interest your debts add per day, unrounded cents. */
  debtDailyInterest: number;
  debtAnnualInterestCents: Cents;
  /** Liquid = cash category. */
  liquidCents: Cents;
  debtToAssetRatio: number | null;
  staleAccountIds: string[];
  accountCount: number;
  /** Across investment/retirement accounts that have money-put-in figures. */
  investedInCents: Cents;
  investedValueCents: Cents;
  investmentGainCents: Cents;
  /** Across accounts with a credit limit. */
  creditLimitCents: Cents;
  creditBalanceCents: Cents;
  creditUtilization: number | null;
  /** Annual + monthly service fees you'll pay over a year (late/overdraft fees only happen if triggered). */
  expectedAnnualFeesCents: Cents;
}

export const STALE_AFTER_DAYS = 35;

export function summarize(accounts: AccountForCalc[], today: ISODate): Summary {
  const s: Summary = {
    totalAssetsCents: 0,
    cashCents: 0,
    investmentsCents: 0,
    retirementCents: 0,
    otherAssetsCents: 0,
    totalDebtCents: 0,
    netWorthCents: 0,
    monthlyContributionsCents: 0,
    monthlyEmployerCents: 0,
    guaranteedAnnualInterestCents: 0,
    expectedAnnualGrowthCents: 0,
    debtDailyInterest: 0,
    debtAnnualInterestCents: 0,
    liquidCents: 0,
    debtToAssetRatio: null,
    staleAccountIds: [],
    accountCount: accounts.length,
    investedInCents: 0,
    investedValueCents: 0,
    investmentGainCents: 0,
    creditLimitCents: 0,
    creditBalanceCents: 0,
    creditUtilization: null,
    expectedAnnualFeesCents: 0,
  };
  let guaranteed = 0;
  let expected = 0;
  for (const a of accounts) {
    const bal = a.balanceCents;
    const rate = a.class === 'liability' ? effectiveRatePpm(a.ratePpm, a.promoRatePpm, a.promoEndsOn, today) : (a.ratePpm ?? 0);
    s.expectedAnnualFeesCents += (a.annualFeeCents ?? 0) + (a.monthlyFeeCents ?? 0) * 12;
    if (a.class === 'asset') {
      s.totalAssetsCents += bal;
      if (a.category === 'cash') s.cashCents += bal;
      else if (a.category === 'investment') s.investmentsCents += bal;
      else if (a.category === 'retirement') s.retirementCents += bal;
      else s.otherAssetsCents += bal;
      s.monthlyContributionsCents += toMonthly(a.contributionCents, a.contributionFrequency);
      const employer = toMonthly(a.employerContributionCents, a.contributionFrequency);
      s.monthlyEmployerCents += employer;
      s.monthlyContributionsCents += employer;
      if (a.contributedCents != null || a.employerContributedCents != null) {
        const inCents = (a.contributedCents ?? 0) + (a.employerContributedCents ?? 0);
        s.investedInCents += inCents;
        s.investedValueCents += bal;
      }
      if (a.rateKind === 'apy') guaranteed += simpleAnnualGrowth(bal, rate);
      else if (a.rateKind === 'expected_return') expected += simpleAnnualGrowth(bal, rate);
    } else {
      s.totalDebtCents += bal;
      s.debtDailyInterest += dailyInterest(bal, rate, a.dayCount);
      if (a.creditLimitCents && a.creditLimitCents > 0) {
        s.creditLimitCents += a.creditLimitCents;
        s.creditBalanceCents += bal;
      }
    }
    if (!a.balanceAsOf || daysBetween(a.balanceAsOf, today) > STALE_AFTER_DAYS) s.staleAccountIds.push(a.id);
  }
  s.liquidCents = s.cashCents;
  s.investmentGainCents = s.investedValueCents - s.investedInCents;
  s.creditUtilization = s.creditLimitCents > 0 ? s.creditBalanceCents / s.creditLimitCents : null;
  s.netWorthCents = s.totalAssetsCents - s.totalDebtCents;
  s.guaranteedAnnualInterestCents = Math.round(guaranteed);
  s.expectedAnnualGrowthCents = Math.round(expected);
  s.debtAnnualInterestCents = Math.round(
    accounts.filter((a) => a.class === 'liability').reduce((t, a) => t + dailyInterest(a.balanceCents, effectiveRatePpm(a.ratePpm, a.promoRatePpm, a.promoEndsOn, today), a.dayCount) * a.dayCount, 0),
  );
  s.debtToAssetRatio = s.totalAssetsCents > 0 ? s.totalDebtCents / s.totalAssetsCents : null;
  return s;
}

/** Totals by category for allocation charts (assets only). */
export function allocationByCategory(accounts: AccountForCalc[]): { category: AccountCategory; cents: Cents }[] {
  const m = new Map<AccountCategory, Cents>();
  for (const a of accounts) {
    if (a.class !== 'asset' || a.balanceCents <= 0) continue;
    m.set(a.category, (m.get(a.category) ?? 0) + a.balanceCents);
  }
  return [...m.entries()].map(([category, cents]) => ({ category, cents })).sort((x, y) => y.cents - x.cents);
}
