import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { BUILTIN_TYPES, CATEGORY_CLASS, dashboardPrefsSchema } from '@pfa/core';
import type { Database } from '../db/client';
import { accountTypes, users } from '../db/schema';

/** Creates a user and gives them their own copy of the built-in account types. */
export async function createUser(db: Database, input: { email?: string | null; displayName?: string | null } = {}) {
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ email: input.email ?? null, displayName: input.displayName ?? null }).returning();
    if (!user) throw new Error('Could not create user');
    await tx.insert(accountTypes).values(
      BUILTIN_TYPES.map((t, i) => ({
        userId: user.id,
        key: t.key,
        label: t.label,
        class: CATEGORY_CLASS[t.category],
        category: t.category,
        rateKind: t.rateKind,
        dayCount: t.dayCount,
        isBuiltin: true,
        sortOrder: i,
      })),
    );
    return user;
  });
}

/**
 * Local single-user mode: the first user in the database is "you".
 * In hosted mode this is replaced by the authenticated user's id on each request.
 */
export async function ensureLocalUser(db: Database): Promise<string> {
  const [existing] = await db.select().from(users).orderBy(asc(users.createdAt)).limit(1);
  if (existing) return existing.id;
  const user = await createUser(db, { displayName: 'Local user' });
  return user.id;
}

export async function getMe(db: Database, userId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId));
  return { termsVersion: u?.termsVersion ?? null, termsAcceptedAt: u?.termsAcceptedAt ?? null, dashboard: u?.dashboard ?? null };
}

const acceptSchema = z.object({ version: z.string().trim().min(1).max(40) });

/** Records that the user accepted a version of the Terms and Privacy Policy. */
export async function acceptTerms(db: Database, userId: string, body: unknown) {
  const { version } = acceptSchema.parse(body);
  await db.update(users).set({ termsVersion: version, termsAcceptedAt: new Date().toISOString() }).where(eq(users.id, userId));
  return getMe(db, userId);
}

/** Saves which accounts and numbers the dashboard shows. */
export async function saveDashboard(db: Database, userId: string, body: unknown) {
  const prefs = dashboardPrefsSchema.parse(body);
  await db.update(users).set({ dashboard: prefs }).where(eq(users.id, userId));
  return prefs;
}
