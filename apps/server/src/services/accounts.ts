import { and, asc, desc, eq, inArray, lte, max } from 'drizzle-orm';
import {
  accountInputSchema, accountPatchSchema, bulkAccountsSchema, feeFieldsFor, balanceDelta, contributionDelta, tracksContributions, bulkSnapshotSchema, snapshotInputSchema, todayISO,
  transactionInputSchema, contributionInputSchema, currentBalance, balanceTimeline, latestAnchor, sideDelta, clearDate, clearDays, creditLimitInputSchema,
  type AccountDetailDTO, type CreditLimitDTO, type AccountDTO, type Move, type SnapshotDTO, type TransactionDTO,
} from '@pfa/core';
import type { Database } from '../db/client';
import { accounts, accountTypes, balanceSnapshots, creditLimits, expenses, ledger, transactions } from '../db/schema';
import { badRequest, notFound } from '../errors';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
type Db = Database | Tx;

const accountCols = {
  id: accounts.id, typeId: accounts.typeId, name: accounts.name, institution: accounts.institution,
  ratePpm: accounts.ratePpm, contributionCents: accounts.contributionCents,
  contributionFrequency: accounts.contributionFrequency, employerContributionCents: accounts.employerContributionCents,
  openedOn: accounts.openedOn, notes: accounts.notes, balanceCents: accounts.balanceCents,
  balanceAsOf: accounts.balanceAsOf, pendingCents: accounts.pendingCents, pendingCount: accounts.pendingCount, contributedCents: accounts.contributedCents,
  employerContributedCents: accounts.employerContributedCents, creditLimitCents: accounts.creditLimitCents, employerMatch: accounts.employerMatch,
  statementDay: accounts.statementDay, dueDay: accounts.dueDay, promoRatePpm: accounts.promoRatePpm,
  promoEndsOn: accounts.promoEndsOn, annualFeeCents: accounts.annualFeeCents, monthlyFeeCents: accounts.monthlyFeeCents,
  lateFeeCents: accounts.lateFeeCents, overdraftFeeCents: accounts.overdraftFeeCents, feesReviewedOn: accounts.feesReviewedOn,
  payoffTargetOn: accounts.payoffTargetOn, icon: accounts.icon, originalPrincipalCents: accounts.originalPrincipalCents,
  minPaymentCents: accounts.minPaymentCents, termMonths: accounts.termMonths, sortOrder: accounts.sortOrder, createdAt: accounts.createdAt, updatedAt: accounts.updatedAt,
};

async function requireAccount(db: Db, userId: string, id: string) {
  const [row] = await db
    .select({ ...accountCols, class: accountTypes.class, category: accountTypes.category })
    .from(accounts)
    .innerJoin(accountTypes, eq(accountTypes.id, accounts.typeId))
    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
  if (!row) throw notFound('Account');
  return row;
}

async function requireType(db: Db, userId: string, typeId: string) {
  const [t] = await db.select().from(accountTypes).where(and(eq(accountTypes.id, typeId), eq(accountTypes.userId, userId)));
  if (!t) throw badRequest('Unknown account type');
  return t;
}

/** True when the request answers every fee this account type must declare (0 counts as an answer). */
function answersAllFees(type: { key: string | null; category: string; class: string }, input: Record<string, unknown>): boolean {
  const fields = feeFieldsFor(type as Parameters<typeof feeFieldsFor>[0]);
  return fields.length > 0 && fields.every((f) => input[f] !== undefined && input[f] !== null);
}

const extraFields = (input: Record<string, unknown>) => ({
  promoRatePpm: (input.promoRatePpm as number | null | undefined) ?? null,
  promoEndsOn: (input.promoEndsOn as string | null | undefined) ?? null,
  annualFeeCents: (input.annualFeeCents as number | null | undefined) ?? null,
  monthlyFeeCents: (input.monthlyFeeCents as number | null | undefined) ?? null,
  lateFeeCents: (input.lateFeeCents as number | null | undefined) ?? null,
  overdraftFeeCents: (input.overdraftFeeCents as number | null | undefined) ?? null,
  payoffTargetOn: (input.payoffTargetOn as string | null | undefined) ?? null,
  originalPrincipalCents: (input.originalPrincipalCents as number | null | undefined) ?? null,
  minPaymentCents: (input.minPaymentCents as number | null | undefined) ?? null,
  termMonths: (input.termMonths as number | null | undefined) ?? null,
  icon: (input.icon as string | null | undefined) || null,
});

/** Re-reads the newest snapshot and caches it on the account. Called inside the same transaction as any history change. */
/**
 * Money that moved through an account (purchases paid with it, bills, paychecks, transfers),
 * as signed changes to its balance.
 */
export async function accountMoves(db: Db, accountId: string, cls: 'asset' | 'liability'): Promise<Move[]> {
  const spent = await db.select({ on: expenses.occurredOn, createdAt: expenses.createdAt, amt: expenses.amountCents, mode: expenses.clearMode, cleared: expenses.clearedOn, at: expenses.clearedAt })
    .from(expenses).where(eq(expenses.accountId, accountId));
  const out = await db.select({ on: ledger.occurredOn, createdAt: ledger.createdAt, amt: ledger.amountCents, kind: ledger.kind, mode: ledger.fromClearMode, cleared: ledger.fromClearedOn, at: ledger.fromClearedAt })
    .from(ledger).where(eq(ledger.fromAccountId, accountId));
  const inn = await db.select({ on: ledger.occurredOn, createdAt: ledger.createdAt, amt: ledger.amountCents, kind: ledger.kind, mode: ledger.toClearMode, cleared: ledger.toClearedOn, at: ledger.toClearedAt })
    .from(ledger).where(eq(ledger.toAccountId, accountId));
  return [
    ...spent.map((r) => ({ on: r.on, createdAt: r.createdAt, delta: sideDelta(cls, 'out', r.amt), clearOn: clearDate(r.mode, r.cleared, r.on, clearDays('expense', 'out')), clearedAt: r.at })),
    ...out.map((r) => ({ on: r.on, createdAt: r.createdAt, delta: sideDelta(cls, 'out', r.amt), clearOn: clearDate(r.mode, r.cleared, r.on, clearDays(r.kind, 'out')), clearedAt: r.at })),
    ...inn.map((r) => ({ on: r.on, createdAt: r.createdAt, delta: sideDelta(cls, 'in', r.amt), clearOn: clearDate(r.mode, r.cleared, r.on, clearDays(r.kind, 'in')), clearedAt: r.at })),
  ];
}

/**
 * Recomputes an account's cached balance: the latest balance you entered, plus everything that has
 * moved through the account since. `balanceAsOf` stays the date you last confirmed the balance.
 */
export async function refreshBalance(db: Db, accountId: string) {
  const [acct] = await db.select({ cls: accountTypes.class }).from(accounts)
    .innerJoin(accountTypes, eq(accounts.typeId, accountTypes.id)).where(eq(accounts.id, accountId));
  if (!acct) return;
  const anchors = await db.select().from(balanceSnapshots).where(eq(balanceSnapshots.accountId, accountId));
  const latest = latestAnchor(anchors);
  const { balanceCents, pendingCents, pendingCount } = currentBalance(anchors, await accountMoves(db, accountId, acct.cls), todayISO());
  await db
    .update(accounts)
    .set({
      balanceCents, pendingCents, pendingCount,
      balanceAsOf: latest?.asOf ?? null,
      contributedCents: latest?.contributedCents ?? null,
      employerContributedCents: latest?.employerContributedCents ?? null,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(accounts.id, accountId));
}

/** Entered balances plus calculated points for days money moved, for charts. */
async function snapshotsWithMoves(db: Database, userId: string, accountIds?: string[]): Promise<SnapshotDTO[]> {
  const accts = await db.select({ id: accounts.id, cls: accountTypes.class }).from(accounts)
    .innerJoin(accountTypes, eq(accounts.typeId, accountTypes.id))
    .where(and(eq(accounts.userId, userId), accountIds ? inArray(accounts.id, accountIds) : undefined));
  const out: SnapshotDTO[] = [];
  for (const a of accts) {
    const anchors = await db.select().from(balanceSnapshots).where(eq(balanceSnapshots.accountId, a.id));
    const moves = await accountMoves(db, a.id, a.cls);
    for (const r of anchors) out.push(stripUser(r) as SnapshotDTO);
    if (!moves.length) continue;
    const byDate = new Map(anchors.map((r) => [r.asOf, r]));
    let lastAnchor: (typeof anchors)[number] | null = null;
    const sorted = [...anchors].sort((x, y) => x.asOf.localeCompare(y.asOf) || x.createdAt.localeCompare(y.createdAt));
    let ai = 0;
    for (const p of balanceTimeline(anchors, moves)) {
      while (ai < sorted.length && sorted[ai]!.asOf <= p.asOf) lastAnchor = sorted[ai++]!;
      if (!p.derived) {
        // A day with an entered balance and later movements: the day ends at the calculated amount.
        const a = byDate.get(p.asOf);
        if (a && a.balanceCents === p.balanceCents) continue;
      }
      out.push({
        id: `calc:${a.id}:${p.asOf}`, accountId: a.id, asOf: p.asOf, balanceCents: p.balanceCents, source: 'ledger', derived: true,
        contributedCents: lastAnchor?.contributedCents ?? null, employerContributedCents: lastAnchor?.employerContributedCents ?? null,
        note: null, createdAt: `${p.asOf}T23:59:59.999Z`,
      } as SnapshotDTO);
    }
  }
  return out.sort((x, y) => x.asOf.localeCompare(y.asOf) || x.createdAt.localeCompare(y.createdAt));
}

export async function listAccounts(db: Database, userId: string): Promise<AccountDTO[]> {
  return db.select(accountCols).from(accounts).where(eq(accounts.userId, userId)).orderBy(asc(accounts.sortOrder), asc(accounts.createdAt));
}

export async function getAccount(db: Database, userId: string, id: string): Promise<AccountDetailDTO> {
  const { class: _cls, category: _cat, ...acct } = await requireAccount(db, userId, id);
  const snaps = (await snapshotsWithMoves(db, userId, [id])).reverse();
  const txns = (await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.accountId, id), eq(transactions.userId, userId)))
    .orderBy(desc(transactions.occurredOn), desc(transactions.createdAt))).map(stripUser) as TransactionDTO[];
  const limits = (await db.select().from(creditLimits).where(and(eq(creditLimits.accountId, id), eq(creditLimits.userId, userId)))
    .orderBy(asc(creditLimits.effectiveOn), asc(creditLimits.createdAt))).map(stripUser) as CreditLimitDTO[];
  return { ...acct, snapshots: snaps, transactions: txns, limits };
}

function stripUser<T extends { userId: string }>(row: T): Omit<T, 'userId'> {
  const { userId: _u, ...rest } = row;
  return rest;
}

export async function createAccount(db: Database, userId: string, body: unknown) {
  const input = accountInputSchema.parse(body);
  const type = await requireType(db, userId, input.typeId);
  return db.transaction(async (tx) => {
    const [{ m } = { m: 0 }] = await tx.select({ m: max(accounts.sortOrder) }).from(accounts).where(eq(accounts.userId, userId));
    return insertAccount(tx, userId, input, type, (m ?? 0) + 1);
  });
}

/**
 * Quick setup: creates many accounts at once. Everything is validated first and written in one
 * transaction, so a bad row means nothing is saved (no half-finished setup to clean up).
 */
export async function createAccountsBulk(db: Database, userId: string, body: unknown) {
  const { items } = bulkAccountsSchema.parse(body);
  const types = new Map<string, Awaited<ReturnType<typeof requireType>>>();
  for (const it of items) if (!types.has(it.typeId)) types.set(it.typeId, await requireType(db, userId, it.typeId));
  return db.transaction(async (tx) => {
    const [{ m } = { m: 0 }] = await tx.select({ m: max(accounts.sortOrder) }).from(accounts).where(eq(accounts.userId, userId));
    const ids: string[] = [];
    let order = (m ?? 0) + 1;
    for (const it of items) ids.push(await insertAccount(tx, userId, it, types.get(it.typeId)!, order++));
    return ids;
  });
}

async function insertAccount(tx: Tx, userId: string, input: ReturnType<typeof accountInputSchema.parse>, type: Awaited<ReturnType<typeof requireType>>, sortOrder: number) {
  const [row] = await tx
    .insert(accounts)
    .values({
      userId, typeId: input.typeId, name: input.name, institution: input.institution ?? null, ratePpm: input.ratePpm ?? null,
      contributionCents: input.contributionCents, contributionFrequency: input.contributionFrequency,
      employerContributionCents: input.employerContributionCents, openedOn: input.openedOn ?? null, notes: input.notes ?? null,
      creditLimitCents: input.creditLimitCents ?? null, statementDay: input.statementDay ?? null, dueDay: input.dueDay ?? null,
      ...extraFields(input),
      feesReviewedOn: answersAllFees(type, input) ? todayISO() : null,
      sortOrder,
    })
    .returning();
  if (!row) throw new Error('Insert failed');
  if (input.creditLimitCents != null) {
    await tx.insert(creditLimits).values({ userId, accountId: row.id, limitCents: input.creditLimitCents, effectiveOn: input.openedOn ?? input.initialBalanceAsOf ?? todayISO() });
  }
  if (input.initialBalanceCents !== undefined) {
    await tx.insert(balanceSnapshots).values({
      userId, accountId: row.id, asOf: input.initialBalanceAsOf ?? todayISO(), balanceCents: input.initialBalanceCents, source: 'opening',
      contributedCents: input.initialContributedCents ?? null, employerContributedCents: input.initialEmployerContributedCents ?? null,
    });
    await refreshBalance(tx, row.id);
  }
  return row.id;
}

export async function updateAccount(db: Database, userId: string, id: string, body: unknown) {
  const input = accountPatchSchema.parse(body);
  const current = await requireAccount(db, userId, id);
  const type = await requireType(db, userId, input.typeId ?? current.typeId);
  await db.transaction(async (tx) => {
    await tx
      .update(accounts)
      .set({ ...input, ...(answersAllFees(type, input) ? { feesReviewedOn: todayISO() } : {}), updatedAt: new Date().toISOString() })
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
    // Changing the limit with Edit records it in the history, dated today (a second change today replaces the first).
    if (input.creditLimitCents != null && input.creditLimitCents !== current.creditLimitCents) {
      const today = todayISO();
      const [same] = await tx.select({ id: creditLimits.id }).from(creditLimits)
        .where(and(eq(creditLimits.accountId, id), eq(creditLimits.userId, userId), eq(creditLimits.effectiveOn, today)));
      if (same) await tx.update(creditLimits).set({ limitCents: input.creditLimitCents }).where(eq(creditLimits.id, same.id));
      else await tx.insert(creditLimits).values({ userId, accountId: id, limitCents: input.creditLimitCents, effectiveOn: today });
    }
  });
}

// ---- Credit limit history ----

/** Keeps accounts.credit_limit_cents equal to the latest change that has taken effect. */
async function syncLimit(tx: Db, userId: string, accountId: string) {
  const [latest] = await tx.select({ limitCents: creditLimits.limitCents }).from(creditLimits)
    .where(and(eq(creditLimits.accountId, accountId), eq(creditLimits.userId, userId), lte(creditLimits.effectiveOn, todayISO())))
    .orderBy(desc(creditLimits.effectiveOn), desc(creditLimits.createdAt)).limit(1);
  if (latest) await tx.update(accounts).set({ creditLimitCents: latest.limitCents, updatedAt: new Date().toISOString() })
    .where(and(eq(accounts.id, accountId), eq(accounts.userId, userId)));
}

/** Record a limit change on any date (e.g. one that happened before you started using the app). */
export async function addCreditLimit(db: Database, userId: string, accountId: string, body: unknown) {
  const input = creditLimitInputSchema.parse(body);
  if (input.effectiveOn > todayISO()) throw badRequest('The date can’t be in the future');
  await requireAccount(db, userId, accountId);
  await db.transaction(async (tx) => {
    await tx.insert(creditLimits).values({ userId, accountId, limitCents: input.limitCents, effectiveOn: input.effectiveOn, note: input.note ?? null });
    await syncLimit(tx, userId, accountId);
  });
}

export async function deleteCreditLimit(db: Database, userId: string, id: string) {
  const [row] = await db.select().from(creditLimits).where(and(eq(creditLimits.id, id), eq(creditLimits.userId, userId)));
  if (!row) throw notFound('Limit change');
  await db.transaction(async (tx) => {
    await tx.delete(creditLimits).where(eq(creditLimits.id, id));
    await syncLimit(tx, userId, row.accountId);
  });
}

export async function deleteAccount(db: Database, userId: string, id: string) {
  await requireAccount(db, userId, id);
  await db.delete(accounts).where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
}

/** Copies an account's settings and its current balance (as an opening entry dated today). History is not copied. */
export async function duplicateAccount(db: Database, userId: string, id: string) {
  const src = await requireAccount(db, userId, id);
  return createAccount(db, userId, {
    typeId: src.typeId, name: `${src.name} (copy)`.slice(0, 80), institution: src.institution, ratePpm: src.ratePpm,
    contributionCents: src.contributionCents, contributionFrequency: src.contributionFrequency,
    employerContributionCents: src.employerContributionCents, openedOn: src.openedOn, notes: src.notes,
    creditLimitCents: src.creditLimitCents, statementDay: src.statementDay, dueDay: src.dueDay,
    promoRatePpm: src.promoRatePpm, promoEndsOn: src.promoEndsOn, annualFeeCents: src.annualFeeCents, monthlyFeeCents: src.monthlyFeeCents,
    lateFeeCents: src.lateFeeCents, overdraftFeeCents: src.overdraftFeeCents, payoffTargetOn: src.payoffTargetOn, icon: src.icon,
    originalPrincipalCents: src.originalPrincipalCents, minPaymentCents: src.minPaymentCents, termMonths: src.termMonths,
    initialBalanceCents: src.balanceCents, initialBalanceAsOf: todayISO(),
    initialContributedCents: src.contributedCents, initialEmployerContributedCents: src.employerContributedCents,
  });
}

export async function reorderAccounts(db: Database, userId: string, ids: string[]) {
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx.update(accounts).set({ sortOrder: i + 1 }).where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
    }
  });
}

// ---- Balance history ----

export async function addSnapshot(db: Database, userId: string, accountId: string, body: unknown) {
  const input = snapshotInputSchema.parse(body);
  const acct = await requireAccount(db, userId, accountId);
  await db.transaction(async (tx) => {
    await tx.insert(balanceSnapshots).values({
      userId, accountId, asOf: input.asOf, balanceCents: input.balanceCents, note: input.note ?? null, source: 'manual',
      // Not provided → carry the previous money-put-in figures forward so every entry is complete.
      contributedCents: input.contributedCents !== undefined ? input.contributedCents : acct.contributedCents,
      employerContributedCents: input.employerContributedCents !== undefined ? input.employerContributedCents : acct.employerContributedCents,
    });
    await refreshBalance(tx, accountId);
  });
}

/** The quick-update screen: many balances, one date, one transaction. All succeed or none do. */
export async function bulkSnapshots(db: Database, userId: string, body: unknown) {
  const input = bulkSnapshotSchema.parse(body);
  const ids = [...new Set(input.items.map((i) => i.accountId))];
  if (ids.length !== input.items.length) throw badRequest('An account appears twice');
  const owned = await db
    .select({ id: accounts.id, contributedCents: accounts.contributedCents, employerContributedCents: accounts.employerContributedCents })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.id, ids)));
  if (owned.length !== ids.length) throw badRequest('One or more accounts were not found');
  const prev = new Map(owned.map((o) => [o.id, o]));
  await db.transaction(async (tx) => {
    await tx.insert(balanceSnapshots).values(
      input.items.map((i) => ({
        userId, accountId: i.accountId, asOf: input.asOf, balanceCents: i.balanceCents, source: 'bulk' as const,
        contributedCents: prev.get(i.accountId)?.contributedCents ?? null,
        employerContributedCents: prev.get(i.accountId)?.employerContributedCents ?? null,
      })),
    );
    for (const id of ids) await refreshBalance(tx, id);
  });
  return { updated: ids.length };
}

export async function deleteSnapshot(db: Database, userId: string, snapshotId: string) {
  const [snap] = await db
    .select()
    .from(balanceSnapshots)
    .where(and(eq(balanceSnapshots.id, snapshotId), eq(balanceSnapshots.userId, userId)));
  if (!snap) throw notFound('Balance entry');
  await db.transaction(async (tx) => {
    await tx.delete(balanceSnapshots).where(eq(balanceSnapshots.id, snapshotId));
    await refreshBalance(tx, snap.accountId);
  });
}

export async function listAllSnapshots(db: Database, userId: string): Promise<SnapshotDTO[]> {
  return snapshotsWithMoves(db, userId);
}

// ---- Deposits / withdrawals ----

export async function addTransaction(db: Database, userId: string, accountId: string, body: unknown) {
  const input = transactionInputSchema.parse(body);
  const acct = await requireAccount(db, userId, accountId);
  await db.transaction(async (tx) => {
    await tx.insert(transactions).values({
      userId, accountId, occurredOn: input.occurredOn, kind: input.kind, amountCents: input.amountCents, note: input.note ?? null,
    });
    if (input.applyToBalance) {
      // The new entry is a bank balance, so start from what the bank shows (pending items stay pending on top).
      const next = acct.balanceCents - acct.pendingCents + balanceDelta(input.kind, acct.class, input.amountCents);
      if (next < 0) throw badRequest('That would make the balance negative');
      let contributed = acct.contributedCents;
      let employer = acct.employerContributedCents;
      if (tracksContributions(acct.category)) {
        const d = contributionDelta(input.kind, input.amountCents);
        if (d.you) contributed = Math.max(0, (contributed ?? 0) + d.you);
        if (d.employer) employer = Math.max(0, (employer ?? 0) + d.employer);
      }
      await tx.insert(balanceSnapshots).values({
        userId, accountId, asOf: input.occurredOn, balanceCents: next, source: 'transaction', note: input.note ?? null,
        contributedCents: contributed, employerContributedCents: employer,
      });
      await refreshBalance(tx, accountId);
    }
  });
}

/**
 * Your contribution and your employer's in one step: both are recorded, the balance goes up by the
 * total, and the "put in to date" totals move with them (that's what the gain figure is measured against).
 */
export async function addContribution(db: Database, userId: string, accountId: string, body: unknown) {
  const input = contributionInputSchema.parse(body);
  const acct = await requireAccount(db, userId, accountId);
  if (!tracksContributions(acct.category)) throw badRequest('Contributions are for retirement and investment accounts');
  if (acct.balanceAsOf && input.occurredOn < acct.balanceAsOf) {
    throw badRequest(`Your last balance update was ${acct.balanceAsOf}, so this is already counted in it. Date it on or after that day, or just update the balance.`);
  }
  await db.transaction(async (tx) => {
    const note = input.note ?? null;
    if (input.youCents > 0) await tx.insert(transactions).values({ userId, accountId, occurredOn: input.occurredOn, kind: 'contribution', amountCents: input.youCents, note });
    if (input.employerCents > 0) await tx.insert(transactions).values({ userId, accountId, occurredOn: input.occurredOn, kind: 'employer_contribution', amountCents: input.employerCents, note });
    await tx.insert(balanceSnapshots).values({
      userId, accountId, asOf: input.occurredOn, balanceCents: acct.balanceCents + input.youCents + input.employerCents, source: 'transaction',
      note: note ?? 'Contribution',
      contributedCents: (acct.contributedCents ?? 0) + input.youCents,
      employerContributedCents: input.employerCents || acct.employerContributedCents != null ? (acct.employerContributedCents ?? 0) + input.employerCents : null,
    });
    if (input.employerMatch !== undefined) await tx.update(accounts).set({ employerMatch: input.employerMatch ?? null }).where(eq(accounts.id, accountId));
    await refreshBalance(tx, accountId);
  });
}

export async function deleteTransaction(db: Database, userId: string, id: string) {
  const res = await db.delete(transactions).where(and(eq(transactions.id, id), eq(transactions.userId, userId))).returning({ id: transactions.id });
  if (!res.length) throw notFound('Transaction');
}
