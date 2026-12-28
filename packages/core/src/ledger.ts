/**
 * The ledger: money moving into, out of, and between accounts.
 *
 * Balances you type in (or read from a statement) are anchors: they are the truth on their date.
 * Every movement after an anchor (a purchase on a card, a bill paid from checking, a paycheck,
 * a transfer, a card payment) adjusts the balance from there. Entering a new balance resets the
 * anchor, so any drift between the app and the bank is corrected the next time you update it.
 */
import { z } from 'zod';
import { isISODate, type ISODate } from './dates';
import type { Cents } from './money';

export const LEDGER_KINDS = ['transfer', 'card_payment', 'loan_payment', 'paycheck', 'income', 'bill', 'refund'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];
export const LEDGER_LABEL: Record<LedgerKind, string> = {
  transfer: 'Transfer', card_payment: 'Card payment', loan_payment: 'Loan payment', paycheck: 'Paycheck',
  income: 'Money in', bill: 'Bill', refund: 'Refund',
};

const isoDate = z.string().refine(isISODate, 'Expected a date as YYYY-MM-DD');
const amount = z.number().int().positive('Enter an amount above zero').max(1e13);
const note = z.string().trim().max(200).nullish();

/** Move money between two of your accounts (also used to pay a card or a loan from checking). */
export const transferInputSchema = z.object({
  fromAccountId: z.string().uuid(),
  toAccountId: z.string().uuid(),
  amountCents: amount,
  occurredOn: isoDate,
  note,
}).refine((v) => v.fromAccountId !== v.toAccountId, { message: 'Pick two different accounts', path: ['toAccountId'] });
export type TransferInput = z.input<typeof transferInputSchema>;

/** Money received: a paycheck (tied to an income source) or any other money in. */
export const receiptInputSchema = z.object({
  incomeId: z.string().uuid().nullish(),
  accountId: z.string().uuid().nullish(),
  amountCents: amount,
  occurredOn: isoDate,
  /** For a paycheck: the scheduled payday this covers (so the reminder for that day goes away). */
  payDate: isoDate.nullish(),
  description: z.string().trim().max(120).nullish(),
  note,
  /** Money back for a purchase (onto a card or into a bank account) rather than income. */
  refund: z.boolean().optional(),
});
export type ReceiptInput = z.input<typeof receiptInputSchema>;

/** Marks a scheduled paycheck as handled without recording money (e.g. a skipped or unpaid week). */
export const skipPaycheckSchema = z.object({ incomeId: z.string().uuid(), payDate: isoDate });

export interface LedgerDTO {
  id: string;
  kind: LedgerKind;
  occurredOn: ISODate;
  amountCents: Cents;
  fromAccountId: string | null;
  toAccountId: string | null;
  categoryId: string | null;
  recurringId: string | null;
  incomeId: string | null;
  payDate: ISODate | null;
  description: string | null;
  note: string | null;
  source: 'manual' | 'auto';
  createdAt: string;
}

/** One line of the combined activity feed: ledger movements and logged spending together. */
export interface ActivityDTO {
  id: string;
  /** 'expense' rows come from logged spending; everything else from the ledger. */
  kind: LedgerKind | 'expense';
  occurredOn: ISODate;
  amountCents: Cents;
  fromAccountId: string | null;
  toAccountId: string | null;
  categoryId: string | null;
  description: string | null;
  note: string | null;
  source: 'manual' | 'auto' | 'import';
  createdAt: string;
  /** Not yet cleared at the bank (for the account you filtered to, or any side when unfiltered). */
  pending: boolean;
}

export interface PendingPaycheckDTO { incomeId: string; name: string; payDate: ISODate; accountId: string | null; minimumCents: Cents; averageCents: Cents | null }

/**
 * How a movement changes one account's balance. Assets hold money (checking goes down when you spend).
 * Liabilities are owed (a card goes up when you spend on it, down when you pay it).
 */
export function sideDelta(cls: 'asset' | 'liability', side: 'out' | 'in', amountCents: Cents): Cents {
  if (cls === 'asset') return side === 'out' ? -amountCents : amountCents;
  return side === 'out' ? amountCents : -amountCents;
}

export interface Anchor { asOf: ISODate; createdAt: string; balanceCents: Cents }
/**
 * One movement's effect on one account. `clearOn` is when the bank shows it: an explicit date once
 * you've confirmed it, otherwise an estimate; null means "still pending" (you said it hasn't cleared).
 */
export interface Move {
  on: ISODate; createdAt: string; delta: Cents; clearOn?: ISODate | null;
  /** When it was confirmed cleared (breaks same-day ties with a bank balance); defaults to createdAt. */
  clearedAt?: string | null;
}

// ---- Pending vs cleared ----

/**
 * Whether the bank has taken a transaction out (or put it in) yet.
 *  - auto: assume it clears a typical number of days after the date (see clearDays)
 *  - cleared: you confirmed it, on clearedOn
 *  - pending: you confirmed it has NOT cleared yet
 */
export const CLEAR_MODES = ['auto', 'cleared', 'pending'] as const;
export type ClearMode = (typeof CLEAR_MODES)[number];

/**
 * Typical days until a transaction shows at the bank. Estimates only: reconciling with the bank
 * corrects any that take longer.
 */
export function clearDays(kind: LedgerKind | 'expense', side: 'out' | 'in'): number {
  switch (kind) {
    case 'paycheck': case 'income': return 0; // direct deposit lands on payday
    case 'bill': return 1;
    case 'expense': return 2;
    case 'transfer': return 1;
    case 'card_payment': case 'loan_payment': return side === 'out' ? 1 : 2;
    case 'refund': return 3;
    default: return 2;
  }
}

/** The date the bank shows it, or null while it's pending. */
export function clearDate(mode: ClearMode | string | null | undefined, clearedOn: ISODate | null | undefined, occurredOn: ISODate, days: number): ISODate | null {
  if (mode === 'pending') return null;
  if (mode === 'cleared') return clearedOn ?? occurredOn;
  return addDaysISO(occurredOn, days);
}

/**
 * Does a movement need adding on top of a balance you copied from the bank?
 * Yes if the bank hadn't cleared it by that date (still pending, or it cleared later). A balance you
 * typed in reflects what the bank showed then, so everything still in flight is added on top.
 */
export function afterAnchor(m: Move, a: Anchor | null): boolean {
  if (!a) return true;
  const c = m.clearOn === undefined ? m.on : m.clearOn;
  if (c === null) return true;
  return c > a.asOf || (c === a.asOf && (m.clearedAt ?? m.createdAt) > a.createdAt);
}

/**
 * Your real balance: the latest bank balance you entered, plus everything that hadn't cleared by then.
 * `pendingCents` is the part that hasn't cleared as of today, so the bank should show balance − pending.
 */
export function currentBalance(anchors: Anchor[], moves: Move[], today?: ISODate): { balanceCents: Cents; asOf: ISODate | null; pendingCents: Cents; pendingCount: number } {
  const anchor = latestAnchor(anchors);
  let bal = anchor?.balanceCents ?? 0;
  let asOf = anchor?.asOf ?? null;
  let pending = 0, count = 0;
  for (const m of moves) {
    if (!afterAnchor(m, anchor)) continue;
    bal += m.delta;
    if (!asOf || m.on > asOf) asOf = m.on;
    const c = m.clearOn === undefined ? m.on : m.clearOn;
    if (today && (c === null || c > today)) { pending += m.delta; count++; }
  }
  return { balanceCents: bal, asOf, pendingCents: pending, pendingCount: count };
}

export function latestAnchor<T extends Anchor>(anchors: T[]): T | null {
  let best: T | null = null;
  for (const a of anchors) if (!best || a.asOf > best.asOf || (a.asOf === best.asOf && a.createdAt > best.createdAt)) best = a;
  return best;
}

/**
 * The balance over time, one point per day that something happened: anchors set the value, movements
 * add to it. `derived` marks points that come from movements rather than a balance you entered.
 */
export function balanceTimeline(anchors: Anchor[], moves: Move[]): { asOf: ISODate; balanceCents: Cents; derived: boolean }[] {
  type Ev = { on: ISODate; createdAt: string; anchor?: Anchor; delta?: Cents };
  const events: Ev[] = [
    ...anchors.map((a) => ({ on: a.asOf, createdAt: a.createdAt, anchor: a })),
    ...moves.map((m) => ({ on: m.on, createdAt: m.createdAt, delta: m.delta })),
  ].sort((x, y) => (x.on === y.on ? x.createdAt.localeCompare(y.createdAt) : x.on.localeCompare(y.on)));
  const out: { asOf: ISODate; balanceCents: Cents; derived: boolean }[] = [];
  let bal: Cents | null = null;
  for (const e of events) {
    let derived: boolean;
    if (e.anchor) { bal = e.anchor.balanceCents; derived = false; }
    else { if (bal == null) bal = 0; bal += e.delta!; derived = true; }
    const last = out[out.length - 1];
    if (last && last.asOf === e.on) { last.balanceCents = bal; last.derived = last.derived && derived; }
    else out.push({ asOf: e.on, balanceCents: bal, derived });
  }
  return out;
}

/**
 * Credit card timing. Card issuers report your balance to the credit bureaus on the statement
 * closing date, so paying before that date lowers the utilization they see.
 */
export function cardTiming(today: ISODate, statementDay: number | null, dueDay: number | null) {
  const next = (day: number | null, from: ISODate) => {
    if (!day) return null;
    const [y, m, d] = from.split('-').map(Number) as [number, number, number];
    const clamp = (yy: number, mm: number) => Math.min(day, new Date(Date.UTC(yy, mm, 0)).getUTCDate());
    let yy = y, mm = m;
    if (d > clamp(yy, mm)) { mm += 1; if (mm > 12) { mm = 1; yy += 1; } }
    return `${yy}-${String(mm).padStart(2, '0')}-${String(clamp(yy, mm)).padStart(2, '0')}`;
  };
  const closes = next(statementDay, today);
  const due = next(dueDay, today);
  const days = (iso: string | null) => (iso ? Math.round((Date.parse(iso) - Date.parse(today)) / 864e5) : null);
  // Aim a few days early so the payment has posted before the statement is cut.
  const payBy = closes ? addDaysISO(closes, -3) : null;
  return { statementCloses: closes, daysToClose: days(closes), payBy: payBy && payBy >= today ? payBy : today, due, daysToDue: days(due) };
}

function addDaysISO(iso: ISODate, n: number): ISODate {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Quick amounts for paying a card: in full, down to a utilization target, or the minimum. */
export function cardPaymentPresets(balanceCents: Cents, limitCents: Cents | null, minPaymentCents: Cents | null) {
  const out: { key: string; label: string; cents: Cents; hint: string }[] = [];
  if (balanceCents <= 0) return out;
  out.push({ key: 'full', label: 'Full balance', cents: balanceCents, hint: 'No interest, and the best utilization' });
  if (limitCents && limitCents > 0) {
    for (const pct of [10, 30]) {
      const target = Math.floor((limitCents * pct) / 100);
      if (balanceCents > target) out.push({ key: `u${pct}`, label: `Under ${pct}% used`, cents: balanceCents - target + 100, hint: `Leaves about ${pct}% of your limit reported` });
    }
  }
  if (minPaymentCents && minPaymentCents > 0 && minPaymentCents < balanceCents) out.push({ key: 'min', label: 'Minimum', cents: minPaymentCents, hint: 'Avoids a late fee; interest still builds' });
  return out;
}

/** Summary of a variable paycheck's history. */
export function paycheckStats(amounts: Cents[], minimumCents: Cents) {
  if (!amounts.length) return null;
  const total = amounts.reduce((t, a) => t + a, 0);
  const avg = Math.round(total / amounts.length);
  return {
    count: amounts.length, totalCents: total, averageCents: avg,
    highCents: Math.max(...amounts), lowCents: Math.min(...amounts),
    aboveMinimumCents: amounts.reduce((t, a) => t + Math.max(0, a - minimumCents), 0),
  };
}

/** One transaction's effect on one account, as listed when reconciling with the bank. */
export interface ClearableDTO {
  source: 'expense' | 'ledger';
  id: string;
  side: 'out' | 'in';
  occurredOn: ISODate;
  description: string;
  amountCents: Cents;
  /** Signed effect on this account's balance. */
  deltaCents: Cents;
  mode: ClearMode;
  /** When the bank shows it (confirmed or estimated); null if confirmed still pending. */
  clearOn: ISODate | null;
}

const clearRef = z.object({ source: z.enum(['expense', 'ledger']), id: z.string().uuid(), side: z.enum(['out', 'in']) });

/** "The bank shows $X today, and of these, the ticked ones have cleared." */
export const reconcileInputSchema = z.object({
  asOf: isoDate,
  balanceCents: z.number().int().min(-1e13).max(1e13),
  items: z.array(clearRef.extend({ cleared: z.boolean() })).max(2000),
});
export type ReconcileInput = z.input<typeof reconcileInputSchema>;

/** Mark one transaction cleared / pending / back to the estimate. */
export const setClearSchema = clearRef.extend({ mode: z.enum(CLEAR_MODES), clearedOn: isoDate.nullish() });
export type SetClearInput = z.input<typeof setClearSchema>;

/**
 * What the bank should show after you tick which items have cleared: your balance minus everything
 * still pending. Compare with the bank's number to spot something unrecorded.
 */
export function expectedBankBalance(balanceCents: Cents, items: { deltaCents: Cents; cleared: boolean }[]): Cents {
  return balanceCents - items.filter((i) => !i.cleared).reduce((t, i) => t + i.deltaCents, 0);
}
