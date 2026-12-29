import { and, asc, eq, inArray } from 'drizzle-orm';
import { importBalancesSchema, importExpensesSchema, reviewInputSchema, templateInputSchema } from '@pfa/core';
import type { Database } from '../db/client';
import { accounts, balanceSnapshots, budgetCategories, expenses, expenseTemplates, reviews } from '../db/schema';
import { badRequest } from '../errors';
import { userTable } from './crud';
import { refreshBalance } from './accounts';

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Expenses from a CSV. Category names are matched case-insensitively. All rows go in, or none do. */
export async function importExpenses(db: Database, userId: string, body: unknown) {
  const input = importExpensesSchema.parse(body);
  const cats = await db.select().from(budgetCategories).where(eq(budgetCategories.userId, userId));
  const byName = new Map(cats.map((c) => [norm(c.name), c.id]));
  let created = 0;
  if (input.accountId) {
    const [a] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, input.accountId), eq(accounts.userId, userId)));
    if (!a) throw badRequest('Unknown account');
  }
  await db.transaction(async (tx) => {
    if (input.createCategories) {
      const missing = [...new Set(input.rows.map((r) => r.category?.trim()).filter((n): n is string => !!n && !byName.has(norm(n))))];
      for (const name of missing) {
        const [c] = await tx.insert(budgetCategories).values({ userId, name, group: 'variable', sortOrder: 900 }).returning();
        byName.set(norm(name), c!.id);
        created++;
      }
    }
    const rows = input.rows.map((r) => ({
      userId, occurredOn: r.occurredOn, amountCents: r.amountCents, note: r.note ?? null, merchant: r.merchant ?? null,
      accountId: input.accountId ?? null,
      categoryId: r.category ? byName.get(norm(r.category)) ?? null : null,
    }));
    for (let i = 0; i < rows.length; i += 500) await tx.insert(expenses).values(rows.slice(i, i + 500));
    if (input.accountId) await refreshBalance(tx, input.accountId);
  });
  return { imported: input.rows.length, categoriesCreated: created };
}

/**
 * Balance history from a CSV (e.g. a spreadsheet you kept before this app). Account names must match
 * existing accounts; if any row doesn't, nothing is imported and the unknown names are returned.
 */
export async function importBalances(db: Database, userId: string, body: unknown) {
  const input = importBalancesSchema.parse(body);
  const accts = await db.select().from(accounts).where(eq(accounts.userId, userId));
  const byName = new Map(accts.map((a) => [norm(a.name), a]));
  const unknown = [...new Set(input.rows.map((r) => r.account).filter((n) => !byName.has(norm(n))))];
  if (unknown.length) throw badRequest(`These accounts don't exist yet: ${unknown.slice(0, 10).join(', ')}`, { unknown });
  const touched = new Set<string>();
  await db.transaction(async (tx) => {
    const rows = input.rows.map((r) => {
      const a = byName.get(norm(r.account))!;
      touched.add(a.id);
      // Entries newer than the current balance carry its money-put-in figures forward; older ones leave them unknown.
      const newer = !a.balanceAsOf || r.asOf >= a.balanceAsOf;
      return {
        userId, accountId: a.id, asOf: r.asOf, balanceCents: r.balanceCents, source: 'import' as const,
        contributedCents: newer ? a.contributedCents : null, employerContributedCents: newer ? a.employerContributedCents : null,
      };
    });
    for (let i = 0; i < rows.length; i += 500) await tx.insert(balanceSnapshots).values(rows.slice(i, i + 500));
    for (const id of touched) await refreshBalance(tx, id);
  });
  return { imported: input.rows.length, accounts: touched.size };
}

export const templates = userTable(expenseTemplates, 'Template', {
  create: templateInputSchema, update: templateInputSchema.partial(), order: (t) => [asc(t.createdAt)],
  validate: async (db, userId, input) => {
    const id = input.categoryId as string | null | undefined;
    if (!id) return;
    const [c] = await db.select({ id: budgetCategories.id }).from(budgetCategories).where(and(eq(budgetCategories.id, id), eq(budgetCategories.userId, userId)));
    if (!c) throw badRequest('Unknown category');
  },
});

export const reviewLog = userTable(reviews, 'Review', {
  create: reviewInputSchema, update: reviewInputSchema.partial(), order: (t) => [asc(t.createdAt)],
});

export { inArray };
