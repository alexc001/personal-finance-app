import type { AccountCategory } from '../catalog';
import type { Cents } from '../money';

/** Investment and retirement accounts track how much money went in, so gains can be separated from contributions. */
export function tracksContributions(category: AccountCategory): boolean {
  return category === 'investment' || category === 'retirement';
}

/** Employer money only applies to workplace and retirement accounts (401(k), 403(b), HSA, IRAs show it as 0). */
export function tracksEmployer(category: AccountCategory): boolean {
  return category === 'retirement';
}

export interface GainBreakdown {
  /** Your own money put in, net of withdrawals. */
  yourCents: Cents;
  employerCents: Cents;
  totalInCents: Cents;
  valueCents: Cents;
  /** Market growth = value − everything put in. Negative when the account is down. */
  gainCents: Cents;
  /** Gain as a share of money put in, or null when nothing has been put in. */
  gainPct: number | null;
}

export function gainBreakdown(valueCents: Cents, yourCents: Cents | null, employerCents: Cents | null): GainBreakdown | null {
  if (yourCents == null && employerCents == null) return null;
  const you = yourCents ?? 0;
  const emp = employerCents ?? 0;
  const totalIn = you + emp;
  const gain = valueCents - totalIn;
  return {
    yourCents: you,
    employerCents: emp,
    totalInCents: totalIn,
    valueCents,
    gainCents: gain,
    gainPct: totalIn > 0 ? gain / totalIn : null,
  };
}
