import { and, asc, count, eq } from 'drizzle-orm';
import { CATEGORY_CLASS, accountTypeInputSchema, type AccountTypeDTO } from '@pfa/core';
import type { Database } from '../db/client';
import { accounts, accountTypes } from '../db/schema';
import { badRequest, conflict, notFound } from '../errors';

export async function listAccountTypes(db: Database, userId: string): Promise<AccountTypeDTO[]> {
  const rows = await db
    .select({
      id: accountTypes.id, key: accountTypes.key, label: accountTypes.label, class: accountTypes.class,
      category: accountTypes.category, rateKind: accountTypes.rateKind, dayCount: accountTypes.dayCount,
      isBuiltin: accountTypes.isBuiltin, accountCount: count(accounts.id),
    })
    .from(accountTypes)
    .leftJoin(accounts, eq(accounts.typeId, accountTypes.id))
    .where(eq(accountTypes.userId, userId))
    .groupBy(accountTypes.id)
    .orderBy(asc(accountTypes.sortOrder), asc(accountTypes.createdAt));
  return rows.map((r) => ({ ...r, accountCount: Number(r.accountCount) }));
}

export async function createAccountType(db: Database, userId: string, body: unknown) {
  const input = accountTypeInputSchema.parse(body);
  const [row] = await db
    .insert(accountTypes)
    .values({
      userId, key: null, label: input.label, category: input.category, class: CATEGORY_CLASS[input.category],
      rateKind: input.rateKind, dayCount: 365, isBuiltin: false, sortOrder: 1000,
    })
    .returning();
  return row;
}

export async function updateAccountType(db: Database, userId: string, id: string, body: unknown) {
  const input = accountTypeInputSchema.partial().parse(body);
  const [existing] = await db.select().from(accountTypes).where(and(eq(accountTypes.id, id), eq(accountTypes.userId, userId)));
  if (!existing) throw notFound('Account type');
  if (existing.isBuiltin && (input.category || input.rateKind)) throw badRequest('Built-in types can only be renamed');
  const [row] = await db
    .update(accountTypes)
    .set({
      ...(input.label ? { label: input.label } : {}),
      ...(input.category ? { category: input.category, class: CATEGORY_CLASS[input.category] } : {}),
      ...(input.rateKind ? { rateKind: input.rateKind } : {}),
    })
    .where(and(eq(accountTypes.id, id), eq(accountTypes.userId, userId)))
    .returning();
  return row;
}

export async function deleteAccountType(db: Database, userId: string, id: string) {
  const [existing] = await db.select().from(accountTypes).where(and(eq(accountTypes.id, id), eq(accountTypes.userId, userId)));
  if (!existing) throw notFound('Account type');
  if (existing.isBuiltin) throw badRequest('Built-in types cannot be deleted');
  const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(accounts).where(eq(accounts.typeId, id));
  if (Number(n) > 0) throw conflict('This type is used by accounts. Move them to another type first.');
  await db.delete(accountTypes).where(and(eq(accountTypes.id, id), eq(accountTypes.userId, userId)));
}
