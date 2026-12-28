import type { Cents } from './money';

export const FREQUENCIES = ['none', 'weekly', 'biweekly', 'semimonthly', 'monthly', 'quarterly', 'annually'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/** Occurrences per year for each frequency. */
export const PER_YEAR: Record<Frequency, number> = {
  none: 0,
  weekly: 52,
  biweekly: 26,
  semimonthly: 24,
  monthly: 12,
  quarterly: 4,
  annually: 1,
};

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  none: 'None',
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  semimonthly: 'Twice a month',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annually: 'Yearly',
};

/** Converts an amount paid at some frequency into its average monthly equivalent. */
export function toMonthly(amount: Cents, freq: Frequency): Cents {
  return Math.round((amount * PER_YEAR[freq]) / 12);
}

export function toAnnual(amount: Cents, freq: Frequency): Cents {
  return amount * PER_YEAR[freq];
}
