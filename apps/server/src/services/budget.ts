import { and, asc, count, desc, eq, gte, lte } from 'drizzle-orm';
import {
  DEFAULT_CATEGORIES, todayISO, categoryInputSchema, expenseInputSchema, incomeInputSchema, recurringInputSchema, scenarioInputSchema,
} from '@pfa/core';
import type { Database } from '../db/client';
import { accounts, budgetCategories, expenses, incomeSources, recurringItems, scenarios } from '../db/schema';
import { badRequest } from '../errors';
import { userTable } from './crud';
import { refreshAccounts } from './ledger';

/** Gives a user the default category list once. Safe to call on every start. */
export async function ensureDefaultCategories(db: Database, userId: string) {
  const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(budgetCategories).where(eq(budgetCategories.userId, userId));
  if (Number(n) > 0) return;
  await db.insert(budgetCategories).values(
    DEFAULT_CATEGORIES.map((c, i) => ({ userId, name: c.name, group: c.group, isDefault: true, sortOrder: i })),
  );
}

async function ownCategory(db: Database, userId: string, input: Record<string, unknown>) {
  const id = input.categoryId as string | null | undefined;
  if (!id) return;
  const [c] = await db.select({ id: budgetCategories.id }).from(budgetCategories)
    .where(and(eq(budgetCategories.id, id), eq(budgetCategories.userId, userId)));
  if (!c) throw badRequest('Unknown category');
}

async function ownAccount(db: Database, userId: string, input: Record<string, unknown>) {
  const id = input.accountId as string | null | undefined;
  if (!id) return;
  const [a] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, id), eq(accounts.userId, userId)));
  if (!a) throw badRequest('Unknown account');
}

const incomeTable = userTable(incomeSources, 'Income source', {
  create: incomeInputSchema, update: incomeInputSchema.partial(), order: (t) => [asc(t.createdAt)], validate: ownAccount,
});
export const categories = userTable(budgetCategories, 'Category', {
  create: categoryInputSchema, update: categoryInputSchema.partial(), order: (t) => [asc(t.sortOrder), asc(t.createdAt)],
});
const recurringTable = userTable(recurringItems, 'Recurring bill', {
  create: recurringInputSchema, update: recurringInputSchema.partial(), order: (t) => [asc(t.createdAt)],
  validate: async (db, userId, input) => {
    await ownCategory(db, userId, input);
    await ownAccount(db, userId, input);
    await ownAccount(db, userId, { accountId: input.payToAccountId });
    for (const id of (input.payToAccountIds as string[] | null | undefined) ?? []) await ownAccount(db, userId, { accountId: id });
  },
});
const expenseTable = userTable(expenses, 'Expense', {
  create: expenseInputSchema, update: expenseInputSchema.partial(), order: (t) => [desc(t.occurredOn), desc(t.createdAt)],
  validate: async (db, userId, input) => { await ownCategory(db, userId, input); await ownAccount(db, userId, input); },
});

/**
 * Bills and income: linking an account starts tracking from today (past dates aren't back-filled,
 * because your current balance already includes them). Unlinking stops it.
 */
function linked<S extends typeof recurringTable | typeof incomeTable>(store: S, table: typeof recurringItems | typeof incomeSources) {
  return {
    ...store,
    async create(db: Database, userId: string, body: unknown) {
      const row = (await store.create(db, userId, body)) as { id: string; accountId?: string | null };
      if (row.accountId) await db.update(table).set({ postedThrough: todayISO() }).where(eq(table.id, row.id));
      return { ...row, postedThrough: row.accountId ? todayISO() : null };
    },
    async update(db: Database, userId: string, id: string, body: unknown) {
      const [before] = await db.select({ accountId: table.accountId }).from(table).where(and(eq(table.id, id), eq(table.userId, userId)));
      const row = (await store.update(db, userId, id, body)) as { id: string; accountId?: string | null };
      if (row.accountId && row.accountId !== before?.accountId) {
        await db.update(table).set({ postedThrough: todayISO() }).where(eq(table.id, id));
        return { ...row, postedThrough: todayISO() };
      }
      return row;
    },
  };
}
export const recurring = linked(recurringTable, recurringItems);
export const incomes = linked(incomeTable, incomeSources);

/** Logged spending: when it's paid with an account, that account's balance follows. */
export const expenseLog = {
  ...expenseTable,
  async create(db: Database, userId: string, body: unknown) {
    const row = (await expenseTable.create(db, userId, body)) as { accountId?: string | null };
    await refreshAccounts(db, [row.accountId]);
    return row;
  },
  async update(db: Database, userId: string, id: string, body: unknown) {
    const [before] = await db.select({ accountId: expenses.accountId }).from(expenses).where(and(eq(expenses.id, id), eq(expenses.userId, userId)));
    const row = (await expenseTable.update(db, userId, id, body)) as { accountId?: string | null };
    await refreshAccounts(db, [before?.accountId, row.accountId]);
    return row;
  },
  async remove(db: Database, userId: string, id: string) {
    const [before] = await db.select({ accountId: expenses.accountId }).from(expenses).where(and(eq(expenses.id, id), eq(expenses.userId, userId)));
    await expenseTable.remove(db, userId, id);
    await refreshAccounts(db, [before?.accountId]);
  },
};
const scenarioTable = userTable(scenarios, 'Scenario', {
  create: scenarioInputSchema, update: scenarioInputSchema.partial(), order: (t) => [desc(t.updatedAt)], validate: ownAccount,
});
/** Same as the generic table, but edits bump updated_at so the latest scenario lists first. */
export const scenarioStore = {
  ...scenarioTable,
  async update(db: Database, userId: string, id: string, body: unknown) {
    const row = await scenarioTable.update(db, userId, id, body);
    await db.update(scenarios).set({ updatedAt: new Date().toISOString() }).where(and(eq(scenarios.id, id), eq(scenarios.userId, userId)));
    return row;
  },
};

export function expensesBetween(db: Database, userId: string, from?: string, to?: string) {
  return expenseLog.list(db, userId, and(from ? gte(expenses.occurredOn, from) : undefined, to ? lte(expenses.occurredOn, to) : undefined));
}
