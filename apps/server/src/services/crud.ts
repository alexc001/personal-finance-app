import { and, asc, desc, eq, type SQL } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { ZodType } from 'zod';
import type { Database } from '../db/client';
import { notFound } from '../errors';

/**
 * Small typed helper for the simple per-user tables (income, categories, bills, expenses, scenarios).
 * Every query is scoped by user_id; nothing here can read or touch another user's rows.
 */
export function userTable<T extends PgTable & { id: PgColumn; userId: PgColumn }>(table: T, label: string, opts: {
  create: ZodType; update: ZodType; order?: (t: T) => SQL[];
  /** Optional check before writing (e.g. that a referenced category belongs to the user). */
  validate?: (db: Database, userId: string, input: Record<string, unknown>) => Promise<void>;
}) {
  const strip = <R extends Record<string, unknown>>(r: R) => {
    const { userId: _u, ...rest } = r;
    return rest;
  };
  return {
    async list(db: Database, userId: string, where?: SQL) {
      const q = db.select().from(table as PgTable).where(and(eq(table.userId, userId), where)).$dynamic();
      const rows = await (opts.order ? q.orderBy(...opts.order(table)) : q.orderBy(asc(table.id)));
      return (rows as Record<string, unknown>[]).map(strip);
    },
    async create(db: Database, userId: string, body: unknown) {
      const input = opts.create.parse(body) as Record<string, unknown>;
      await opts.validate?.(db, userId, input);
      const [row] = await db.insert(table as PgTable).values({ ...input, userId } as never).returning();
      return strip(row as Record<string, unknown>);
    },
    async update(db: Database, userId: string, id: string, body: unknown) {
      const input = opts.update.parse(body) as Record<string, unknown>;
      await opts.validate?.(db, userId, input);
      const rows = await db.update(table as PgTable).set(input as never).where(and(eq(table.id, id), eq(table.userId, userId))).returning();
      if (!rows.length) throw notFound(label);
      return strip(rows[0] as Record<string, unknown>);
    },
    async remove(db: Database, userId: string, id: string) {
      const rows = await db.delete(table as PgTable).where(and(eq(table.id, id), eq(table.userId, userId))).returning();
      if (!rows.length) throw notFound(label);
    },
  };
}
export { asc, desc };
