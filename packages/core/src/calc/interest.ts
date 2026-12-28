import { ppmToFraction, type RatePpm } from '../rates';
import type { Cents } from '../money';

/**
 * Daily simple interest, as student-loan servicers compute it:
 *   balance × annual rate ÷ days-per-year
 * Federal servicers use 365.25 days; most private lenders use 365.
 * Ported from Loan Interest Watch so both apps agree to the cent.
 * Returns fractional cents on purpose (e.g. 766.42 = $7.6642/day); round only for display.
 */
export function dailyInterest(balance: Cents, rate: RatePpm, dayCount: number): number {
  if (balance <= 0 || rate <= 0) return 0;
  return (balance * ppmToFraction(rate)) / dayCount;
}

/** Interest accrued over a span of (possibly fractional) days at a constant balance. */
export function accruedInterest(balance: Cents, rate: RatePpm, dayCount: number, days: number): number {
  return dailyInterest(balance, rate, dayCount) * Math.max(0, days);
}

/** One year of growth at a nominal annual rate on today's balance, ignoring new contributions. */
export function simpleAnnualGrowth(balance: Cents, rate: RatePpm): number {
  if (balance <= 0 || rate <= 0) return 0;
  return balance * ppmToFraction(rate);
}
