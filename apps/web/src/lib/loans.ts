import { billTargets, splitLoanPayment, toMonthly, type RecurringDTO } from '@pfa/core';
import type { AccountRow } from './data';

export interface LoanPayment {
  /** What goes to this loan each month. */
  cents: number;
  /** 'bill': from a recurring bill (its share when one bill covers several loans); 'entered': typed on the account. */
  source: 'bill' | 'entered';
  billName?: string;
  /** How many loans the bill is split across (1 = the whole bill). */
  sharedWith?: number;
}

/**
 * What you actually pay toward each loan or card per month. A linked bill wins (it's what leaves your
 * checking account); otherwise the monthly payment typed on the account.
 */
export function loanPayments(accounts: AccountRow[], bills: RecurringDTO[]): Map<string, LoanPayment> {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const out = new Map<string, LoanPayment>();
  for (const b of bills) {
    const targets = billTargets(b).map((id) => byId.get(id)).filter((a): a is AccountRow => !!a && a.type.class === 'liability');
    if (!targets.length) continue;
    const monthly = toMonthly(b.amountCents, b.frequency);
    const split = targets.length === 1
      ? new Map([[targets[0]!.id, monthly]])
      : splitLoanPayment(monthly, targets.map((a) => ({ id: a.id, balanceCents: a.balanceCents, aprPpm: a.ratePpm ?? 0 })));
    for (const [id, cents] of split) {
      const prev = out.get(id);
      out.set(id, prev ? { ...prev, cents: prev.cents + cents, billName: `${prev.billName} + ${b.name}` } : { cents, source: 'bill', billName: b.name, sharedWith: targets.length });
    }
  }
  for (const a of accounts) {
    if (!out.has(a.id) && a.type.class === 'liability' && a.minPaymentCents) out.set(a.id, { cents: a.minPaymentCents, source: 'entered' });
  }
  return out;
}
