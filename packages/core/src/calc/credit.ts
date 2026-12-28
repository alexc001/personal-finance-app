import { addMonths, daysBetween, type ISODate } from '../dates';
import type { Cents } from '../money';

/** Next date (on or after `today`) that falls on day-of-month `day`, clamped to short months (e.g. 31 → Feb 28). */
export function nextDayOfMonth(today: ISODate, day: number): ISODate {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const clamp = (yy: number, mm: number) => {
    const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
    return `${yy}-${String(mm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
  };
  const thisMonth = clamp(y, m);
  if (thisMonth >= today) return thisMonth;
  const next = addMonths(`${y}-${String(m).padStart(2, '0')}-01`, 1);
  const [ny, nm] = next.split('-').map(Number) as [number, number];
  return clamp(ny, nm);
}

export interface CreditCardStatus {
  limitCents: Cents;
  balanceCents: Cents;
  availableCents: Cents;
  /** Balance ÷ limit, e.g. 0.23 = 23%. */
  utilization: number;
  nextStatement: ISODate | null;
  daysToStatement: number | null;
  nextDue: ISODate | null;
  daysToDue: number | null;
  /** Payment needed before the statement closes so the reported balance is at or under 10% / 30% of the limit. */
  payForUnder10Cents: Cents;
  payForUnder30Cents: Cents;
  band: 'excellent' | 'good' | 'fair' | 'high';
}

/**
 * Card issuers usually report the statement balance to the credit bureaus, so the balance on the
 * statement closing date is what counts toward utilization. Paying it down before that date lowers
 * reported utilization; paying the statement balance in full by the due date avoids interest.
 */
export function creditCardStatus(opts: {
  balanceCents: Cents; limitCents: Cents; statementDay: number | null; dueDay: number | null; today: ISODate;
}): CreditCardStatus | null {
  const { balanceCents, limitCents, statementDay, dueDay, today } = opts;
  if (!limitCents || limitCents <= 0) return null;
  const utilization = balanceCents / limitCents;
  const nextStatement = statementDay ? nextDayOfMonth(today, statementDay) : null;
  const nextDue = dueDay ? nextDayOfMonth(today, dueDay) : null;
  const payTo = (share: number) => Math.max(0, balanceCents - Math.floor(limitCents * share));
  return {
    limitCents,
    balanceCents,
    availableCents: Math.max(0, limitCents - balanceCents),
    utilization,
    nextStatement,
    daysToStatement: nextStatement ? daysBetween(today, nextStatement) : null,
    nextDue,
    daysToDue: nextDue ? daysBetween(today, nextDue) : null,
    payForUnder10Cents: payTo(0.1),
    payForUnder30Cents: payTo(0.3),
    band: utilization < 0.1 ? 'excellent' : utilization < 0.3 ? 'good' : utilization < 0.5 ? 'fair' : 'high',
  };
}
