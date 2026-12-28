import type { AccountCategory, AccountClass } from './catalog';

export const FEE_FIELDS = ['annualFeeCents', 'monthlyFeeCents', 'lateFeeCents', 'overdraftFeeCents'] as const;
export type FeeField = (typeof FEE_FIELDS)[number];

export const FEE_INFO: Record<FeeField, { label: string; hint: string; recurring: boolean }> = {
  annualFeeCents: { label: 'Annual fee', hint: 'Charged once a year', recurring: true },
  monthlyFeeCents: { label: 'Monthly service fee', hint: 'Maintenance fee, before any waiver', recurring: true },
  lateFeeCents: { label: 'Late payment fee', hint: 'Charged if a payment is late', recurring: false },
  overdraftFeeCents: { label: 'Overdraft / NSF fee', hint: 'Per overdraft or returned item', recurring: false },
};

/** Which fees each kind of account must declare. */
export function feeFieldsFor(type: { key: string | null; category: AccountCategory; class: AccountClass }): FeeField[] {
  if (type.key === 'credit_card') return ['annualFeeCents', 'lateFeeCents'];
  if (type.class === 'liability') return ['lateFeeCents'];
  if (type.key === 'checking') return ['monthlyFeeCents', 'overdraftFeeCents'];
  if (type.category === 'cash') return ['monthlyFeeCents'];
  return [];
}

/** Where to look, in plain words. Generic on purpose: wording differs by institution. */
export function statementHint(type: { key: string | null; category: AccountCategory; class: AccountClass }): string {
  if (type.key === 'credit_card') {
    return 'Your monthly statement lists the credit limit, closing date and payment due date. APRs and fees (annual, late, balance transfer) are in the "Interest Charge Calculation" and fee sections, and in the rates-and-fees table of your card agreement.';
  }
  if (type.class === 'liability') {
    return "Your servicer's statement or online loan details show the current balance, interest rate, minimum payment and late-fee terms.";
  }
  if (type.category === 'retirement') {
    return 'Your provider\'s account summary usually breaks the balance down by source: your contributions, employer contributions, and earnings.';
  }
  if (type.category === 'investment') {
    return 'Your brokerage shows total value and cost basis (what you paid) on the positions or gain/loss page.';
  }
  if (type.category === 'cash') {
    return "Your bank's fee schedule (often linked at the bottom of the account page) lists monthly service and overdraft fees, and how to have them waived.";
  }
  return '';
}
