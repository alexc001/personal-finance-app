import { and, desc, eq, gte, inArray, isNotNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  addDays, billTargets, splitLoanPayment, clearDate, clearDays, latestAnchor, nextOccurrence, paycheckStats, receiptInputSchema, reconcileInputSchema, setClearSchema,
  sideDelta, skipPaycheckSchema, todayISO, transferInputSchema,
  type ActivityDTO, type ClearableDTO, type ClearMode, type ISODate, type LedgerDTO, type PendingPaycheckDTO,
} from '@pfa/core';
import type { Database } from '../db/client';
import { accounts, accountTypes, balanceSnapshots, expenses, incomeSources, ledger, recurringItems } from '../db/schema';
import { badRequest, notFound } from '../errors';
import { refreshBalance } from './accounts';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Db = Database | Tx;

async function ownAccount(db: Db, userId: string, id: string) {
  const [a] = await db.select({ id: accounts.id, cls: accountTypes.class, key: accountTypes.key, name: accounts.name })
    .from(accounts).innerJoin(accountTypes, eq(accounts.typeId, accountTypes.id))
    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
  if (!a) throw badRequest('Unknown account');
  return a;
}

const strip = <T extends { userId: string }>(r: T) => { const { userId: _u, ...rest } = r; return rest; };

// ---- Transfers and payments ----

/** Moves money between two accounts. Paying a card or loan is a transfer into it. */
export async function createTransfer(db: Database, userId: string, body: unknown): Promise<LedgerDTO> {
  const input = transferInputSchema.parse(body);
  const from = await ownAccount(db, userId, input.fromAccountId);
  const to = await ownAccount(db, userId, input.toAccountId);
  const kind = to.cls === 'liability' ? (to.key === 'credit_card' ? 'card_payment' : 'loan_payment') : 'transfer';
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(ledger).values({
      userId, kind, occurredOn: input.occurredOn, amountCents: input.amountCents,
      fromAccountId: from.id, toAccountId: to.id, note: input.note ?? null,
      description: kind === 'transfer' ? `${from.name} → ${to.name}` : `Payment to ${to.name}`,
    }).returning();
    await refreshBalance(tx, from.id);
    await refreshBalance(tx, to.id);
    return strip(row!) as LedgerDTO;
  });
}

/** Records money received: a paycheck for an income source, or any other money in. */
export async function recordReceipt(db: Database, userId: string, body: unknown): Promise<LedgerDTO> {
  const input = receiptInputSchema.parse(body);
  let income: typeof incomeSources.$inferSelect | undefined;
  if (input.incomeId) {
    [income] = await db.select().from(incomeSources).where(and(eq(incomeSources.id, input.incomeId), eq(incomeSources.userId, userId)));
    if (!income) throw badRequest('Unknown income source');
  }
  const accountId = input.accountId ?? income?.accountId ?? null;
  if (!accountId) throw badRequest('Pick the account the money went into');
  await ownAccount(db, userId, accountId);
  const payDate = input.payDate ?? (income ? input.occurredOn : null);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(ledger).values({
      userId, kind: income ? 'paycheck' : input.refund ? 'refund' : 'income', occurredOn: input.occurredOn, amountCents: input.amountCents,
      toAccountId: accountId, incomeId: income?.id ?? null, payDate,
      description: input.description || income?.name || (input.refund ? 'Refund' : 'Money in'), note: input.note ?? null,
    }).returning();
    // That payday is now handled, so it stops asking about it.
    if (income && payDate && (!income.postedThrough || payDate > income.postedThrough)) {
      await tx.update(incomeSources).set({ postedThrough: payDate }).where(eq(incomeSources.id, income.id));
    }
    await refreshBalance(tx, accountId);
    return strip(row!) as LedgerDTO;
  });
}

/** "I didn't get paid that day" / "already entered it another way": stop asking about that payday. */
export async function skipPaycheck(db: Database, userId: string, body: unknown) {
  const { incomeId, payDate } = skipPaycheckSchema.parse(body);
  const rows = await db.update(incomeSources).set({ postedThrough: payDate })
    .where(and(eq(incomeSources.id, incomeId), eq(incomeSources.userId, userId))).returning({ id: incomeSources.id });
  if (!rows.length) throw notFound('Income source');
}

const ledgerPatch = z.object({
  amountCents: z.number().int().positive().max(1e13).optional(),
  occurredOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().trim().max(200).nullish(),
  description: z.string().trim().max(120).nullish(),
});

export async function updateLedger(db: Database, userId: string, id: string, body: unknown) {
  const patch = ledgerPatch.parse(body);
  return db.transaction(async (tx) => {
    const [row] = await tx.update(ledger).set(patch).where(and(eq(ledger.id, id), eq(ledger.userId, userId))).returning();
    if (!row) throw notFound('Entry');
    for (const a of [row.fromAccountId, row.toAccountId]) if (a) await refreshBalance(tx, a);
    return strip(row) as LedgerDTO;
  });
}

export async function deleteLedger(db: Database, userId: string, id: string) {
  await db.transaction(async (tx) => {
    const [row] = await tx.delete(ledger).where(and(eq(ledger.id, id), eq(ledger.userId, userId))).returning();
    if (!row) throw notFound('Entry');
    for (const a of [row.fromAccountId, row.toAccountId]) if (a) await refreshBalance(tx, a);
  });
}

// ---- Activity feed ----

const activityQuery = z.object({ from: z.string().optional(), to: z.string().optional(), accountId: z.string().uuid().optional() });

/** Purchases and money movements together, newest first. */
export async function listActivity(db: Database, userId: string, query: unknown): Promise<ActivityDTO[]> {
  const q = activityQuery.parse(query);
  const exp = await db.select().from(expenses).where(and(
    eq(expenses.userId, userId),
    q.from ? gte(expenses.occurredOn, q.from) : undefined, q.to ? lte(expenses.occurredOn, q.to) : undefined,
    q.accountId ? eq(expenses.accountId, q.accountId) : undefined,
  ));
  const led = await db.select().from(ledger).where(and(
    eq(ledger.userId, userId),
    q.from ? gte(ledger.occurredOn, q.from) : undefined, q.to ? lte(ledger.occurredOn, q.to) : undefined,
    q.accountId ? or(eq(ledger.fromAccountId, q.accountId), eq(ledger.toAccountId, q.accountId)) : undefined,
  ));
  const today = todayISO();
  const isPending = (c: ISODate | null) => c === null || c > today;
  const rows: ActivityDTO[] = [
    ...exp.map((e) => ({
      id: e.id, kind: 'expense' as const, occurredOn: e.occurredOn, amountCents: e.amountCents, fromAccountId: e.accountId, toAccountId: null,
      categoryId: e.categoryId, description: e.merchant, note: e.note, source: 'manual' as const, createdAt: e.createdAt,
      pending: !!e.accountId && isPending(clearDate(e.clearMode, e.clearedOn, e.occurredOn, clearDays('expense', 'out'))),
    })),
    ...led.map((l) => {
      const fromP = !!l.fromAccountId && isPending(clearDate(l.fromClearMode, l.fromClearedOn, l.occurredOn, clearDays(l.kind, 'out')));
      const toP = !!l.toAccountId && isPending(clearDate(l.toClearMode, l.toClearedOn, l.occurredOn, clearDays(l.kind, 'in')));
      const pending = q.accountId ? (l.fromAccountId === q.accountId ? fromP : toP) : fromP || toP;
      return {
        id: l.id, kind: l.kind, occurredOn: l.occurredOn, amountCents: l.amountCents, fromAccountId: l.fromAccountId, toAccountId: l.toAccountId,
        categoryId: l.categoryId, description: l.description, note: l.note, source: (l.source === 'auto' ? 'auto' : 'manual') as 'auto' | 'manual', createdAt: l.createdAt,
        pending,
      };
    }),
  ];
  return rows.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt));
}

export async function listPaychecks(db: Database, userId: string, incomeId?: string) {
  const rows = await db.select().from(ledger).where(and(
    eq(ledger.userId, userId), eq(ledger.kind, 'paycheck'), incomeId ? eq(ledger.incomeId, incomeId) : isNotNull(ledger.incomeId),
  )).orderBy(desc(ledger.occurredOn));
  return rows.map(strip) as LedgerDTO[];
}

// ---- Paydays and due dates ----

/** Scheduled dates after `after` up to and including `upTo`. */
function datesBetween(first: ISODate, frequency: Parameters<typeof nextOccurrence>[1], after: ISODate, upTo: ISODate): ISODate[] {
  const out: ISODate[] = [];
  let d = addDays(after, 1);
  for (let i = 0; i < 400 && d <= upTo; i++) {
    const next = nextOccurrence(first, frequency, d);
    if (!next || next > upTo) break;
    out.push(next);
    d = addDays(next, 1);
  }
  return out;
}

/** Variable paychecks whose payday has come but whose amount hasn't been entered yet. */
export async function pendingPaychecks(db: Database, userId: string, today = todayISO()): Promise<PendingPaycheckDTO[]> {
  const sources = await db.select().from(incomeSources).where(and(eq(incomeSources.userId, userId), eq(incomeSources.varies, true)));
  const out: PendingPaycheckDTO[] = [];
  for (const s of sources) {
    if (!s.nextPayOn) continue;
    const after = s.postedThrough ?? addDays(today, -1);
    const due = datesBetween(s.nextPayOn, s.frequency, after, today);
    if (!due.length) continue;
    const recent = (await listPaychecks(db, userId, s.id)).slice(0, 6).map((p) => p.amountCents);
    const stats = paycheckStats(recent, s.amountCents);
    for (const payDate of due) out.push({ incomeId: s.id, name: s.name, payDate, accountId: s.accountId, minimumCents: s.amountCents, averageCents: stats?.averageCents ?? null });
  }
  return out.sort((a, b) => a.payDate.localeCompare(b.payDate));
}

/**
 * Records every bill and fixed paycheck whose date has arrived, against its linked account.
 * Runs at most once a day per user (and on start). Each bill date is recorded once, ever.
 */
export async function postDue(db: Database, userId: string, today = todayISO()) {
  const touched = new Set<string>();
  await db.transaction(async (tx) => {
    const bills = await tx.select().from(recurringItems).where(and(eq(recurringItems.userId, userId), isNotNull(recurringItems.accountId)));
    // Balances and rates for splitting one payment across several loans.
    const loanInfo = new Map((await tx.select({ id: accounts.id, bal: accounts.balanceCents, rate: accounts.ratePpm }).from(accounts)
      .where(eq(accounts.userId, userId))).map((a) => [a.id, a]));
    for (const b of bills) {
      if (!b.nextDueOn || !b.accountId) continue;
      if (!b.postedThrough) { await tx.update(recurringItems).set({ postedThrough: today }).where(eq(recurringItems.id, b.id)); continue; }
      const due = datesBetween(b.nextDueOn, b.frequency, b.postedThrough, today);
      const targets = billTargets(b).filter((id) => loanInfo.has(id));
      for (const on of due) {
        const base = { userId, kind: 'bill' as const, occurredOn: on, payDate: on, fromAccountId: b.accountId, categoryId: b.categoryId, recurringId: b.id, description: b.name, source: 'auto' as const };
        if (targets.length <= 1) {
          await tx.insert(ledger).values({ ...base, amountCents: b.amountCents, toAccountId: targets[0] ?? null }).onConflictDoNothing();
          continue;
        }
        const split = splitLoanPayment(b.amountCents, targets.map((id) => ({ id, balanceCents: loanInfo.get(id)!.bal, aprPpm: loanInfo.get(id)!.rate ?? 0 })));
        for (const [id, cents] of split) if (cents > 0) await tx.insert(ledger).values({ ...base, amountCents: cents, toAccountId: id }).onConflictDoNothing();
      }
      if (due.length) { touched.add(b.accountId); for (const id of targets) touched.add(id); }
      await tx.update(recurringItems).set({ postedThrough: today }).where(eq(recurringItems.id, b.id));
    }
    const pays = await tx.select().from(incomeSources).where(and(eq(incomeSources.userId, userId), eq(incomeSources.varies, false), isNotNull(incomeSources.accountId)));
    for (const p of pays) {
      if (!p.nextPayOn || !p.accountId || p.amountCents <= 0) continue;
      if (!p.postedThrough) { await tx.update(incomeSources).set({ postedThrough: today }).where(eq(incomeSources.id, p.id)); continue; }
      const due = datesBetween(p.nextPayOn, p.frequency, p.postedThrough, today);
      for (const on of due) {
        await tx.insert(ledger).values({
          userId, kind: 'paycheck', occurredOn: on, payDate: on, amountCents: p.amountCents, toAccountId: p.accountId,
          incomeId: p.id, description: p.name, source: 'auto',
        });
      }
      if (due.length) touched.add(p.accountId);
      await tx.update(incomeSources).set({ postedThrough: today }).where(eq(incomeSources.id, p.id));
    }
    for (const a of touched) await refreshBalance(tx, a);
  });
  return touched.size;
}

// ---- Pending vs cleared ----

async function accountClass(db: Db, userId: string, accountId: string) {
  const [a] = await db.select({ cls: accountTypes.class }).from(accounts).innerJoin(accountTypes, eq(accounts.typeId, accountTypes.id))
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)));
  if (!a) throw notFound('Account');
  return a.cls;
}

/**
 * Everything that has moved through an account since the last balance you entered from the bank:
 * each one either already shows at the bank or is still in flight.
 */
export async function listClearables(db: Database, userId: string, accountId: string): Promise<ClearableDTO[]> {
  const cls = await accountClass(db, userId, accountId);
  const anchors = await db.select().from(balanceSnapshots).where(eq(balanceSnapshots.accountId, accountId));
  const anchor = latestAnchor(anchors);
  const out: ClearableDTO[] = [];
  const keep = (on: ISODate, stamp: string, c: ISODate | null) => {
    if (!anchor) return true;
    if (c === null) return true;
    return c > anchor.asOf || (c === anchor.asOf && stamp > anchor.createdAt) || on > anchor.asOf;
  };
  for (const e of await db.select().from(expenses).where(and(eq(expenses.userId, userId), eq(expenses.accountId, accountId)))) {
    const c = clearDate(e.clearMode, e.clearedOn, e.occurredOn, clearDays('expense', 'out'));
    if (keep(e.occurredOn, e.clearedAt ?? e.createdAt, c)) out.push({ source: 'expense', id: e.id, side: 'out', occurredOn: e.occurredOn, description: e.merchant || e.note || 'Purchase', amountCents: e.amountCents, deltaCents: sideDelta(cls, 'out', e.amountCents), mode: e.clearMode as ClearMode, clearOn: c });
  }
  for (const l of await db.select().from(ledger).where(and(eq(ledger.userId, userId), or(eq(ledger.fromAccountId, accountId), eq(ledger.toAccountId, accountId))))) {
    for (const side of ['out', 'in'] as const) {
      if ((side === 'out' ? l.fromAccountId : l.toAccountId) !== accountId) continue;
      const mode = side === 'out' ? l.fromClearMode : l.toClearMode;
      const c = clearDate(mode, side === 'out' ? l.fromClearedOn : l.toClearedOn, l.occurredOn, clearDays(l.kind, side));
      if (keep(l.occurredOn, (side === 'out' ? l.fromClearedAt : l.toClearedAt) ?? l.createdAt, c)) out.push({ source: 'ledger', id: l.id, side, occurredOn: l.occurredOn, description: l.description || l.kind, amountCents: l.amountCents, deltaCents: sideDelta(cls, side, l.amountCents), mode: mode as ClearMode, clearOn: c });
    }
  }
  return out.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn));
}

async function applyClear(db: Db, userId: string, ref: { source: 'expense' | 'ledger'; id: string; side: 'out' | 'in' }, mode: ClearMode, clearedOn: ISODate | null) {
  if (ref.source === 'expense') {
    const rows = await db.update(expenses).set({ clearMode: mode, clearedOn, clearedAt: sql`now()` as unknown as string }).where(and(eq(expenses.id, ref.id), eq(expenses.userId, userId))).returning({ a: expenses.accountId });
    return rows[0]?.a ?? null;
  }
  // now() is the transaction's start time: when reconciling, it equals the new bank balance's timestamp, so
  // items ticked there count as inside that balance; a later "mark cleared" comes after it.
  const stamp = sql`now()` as unknown as string;
  const patch = ref.side === 'out' ? { fromClearMode: mode, fromClearedOn: clearedOn, fromClearedAt: stamp } : { toClearMode: mode, toClearedOn: clearedOn, toClearedAt: stamp };
  const rows = await db.update(ledger).set(patch).where(and(eq(ledger.id, ref.id), eq(ledger.userId, userId))).returning({ f: ledger.fromAccountId, t: ledger.toAccountId });
  return rows[0] ? (ref.side === 'out' ? rows[0].f : rows[0].t) : null;
}

/**
 * Enter what the bank shows and which transactions it already includes. Ticked items are marked
 * cleared; unticked ones stay pending and keep counting on top of the bank's number.
 */
export async function reconcile(db: Database, userId: string, accountId: string, body: unknown) {
  const input = reconcileInputSchema.parse(body);
  await accountClass(db, userId, accountId);
  await db.transaction(async (tx) => {
    for (const it of input.items) {
      await applyClear(tx, userId, it, it.cleared ? 'cleared' : 'pending', it.cleared ? input.asOf : null);
    }
    // Inserted after the clear updates, so items confirmed cleared today are inside this balance.
    await tx.insert(balanceSnapshots).values({ userId, accountId, asOf: input.asOf, balanceCents: input.balanceCents, source: 'manual', note: 'Matched with bank' });
    await refreshBalance(tx, accountId);
  });
}

/** Mark one transaction cleared (today, unless a date is given), pending, or back to the estimate. */
export async function setClear(db: Database, userId: string, body: unknown) {
  const input = setClearSchema.parse(body);
  await db.transaction(async (tx) => {
    const acct = await applyClear(tx, userId, input, input.mode, input.mode === 'cleared' ? input.clearedOn ?? todayISO() : null);
    if (!acct) throw notFound('Transaction');
    await refreshBalance(tx, acct);
  });
}

const lastRun = new Map<string, string>();
/** Cheap guard so postDue runs once per user per day, whatever triggers it. */
export async function ensurePosted(db: Database, userId: string) {
  const today = todayISO();
  if (lastRun.get(userId) === today) return;
  lastRun.set(userId, today);
  try {
    await postDue(db, userId, today);
    // Estimated clearing dates pass with time, so pending totals are refreshed once a day.
    const ids = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.userId, userId));
    for (const { id } of ids) await refreshBalance(db, id);
  } catch (e) { lastRun.delete(userId); throw e; }
}

/** Refreshes balances for accounts an expense touched (old and new account on edits). */
export async function refreshAccounts(db: Db, ids: (string | null | undefined)[]) {
  for (const id of new Set(ids.filter((x): x is string => !!x))) await refreshBalance(db, id);
}

export { inArray };
