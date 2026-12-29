import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { todayISO } from '@pfa/core';
import type { Database } from '../db/client';
import * as S from '../db/schema';
import { badRequest } from '../errors';

const FORMAT = 'personal-finance-backup';
const VERSION = 1;

/** Tables in insert order (parents first). Deletion runs in reverse. */
const TABLES = [
  ['accountTypes', S.accountTypes],
  ['accounts', S.accounts],
  ['balanceSnapshots', S.balanceSnapshots],
  ['creditLimits', S.creditLimits],
  ['transactions', S.transactions],
  ['incomeSources', S.incomeSources],
  ['budgetCategories', S.budgetCategories],
  ['recurringItems', S.recurringItems],
  ['expenses', S.expenses],
  ['ledger', S.ledger],
  ['scenarios', S.scenarios],
  ['expenseTemplates', S.expenseTemplates],
  ['reviews', S.reviews],
] as const;

type TableKey = (typeof TABLES)[number][0];
export interface BackupFile {
  format: typeof FORMAT;
  version: number;
  exportedAt: string;
  data: Record<TableKey, Record<string, unknown>[]>;
}

/** Everything that belongs to one user, as plain JSON. */
export async function exportAll(db: Database, userId: string): Promise<BackupFile> {
  const data = {} as BackupFile['data'];
  for (const [key, table] of TABLES) {
    const rows = await db.select().from(table).where(eq(table.userId, userId));
    data[key] = rows.map(({ userId: _u, ...r }) => r);
  }
  return { format: FORMAT, version: VERSION, exportedAt: new Date().toISOString(), data };
}

/**
 * Replaces all of the user's data with a backup, in one transaction: if any row is invalid,
 * nothing changes. The current data is saved to the backup folder first.
 */
export async function restoreAll(db: Database, userId: string, body: unknown, backupDir: string) {
  const file = body as Partial<BackupFile>;
  if (!file || file.format !== FORMAT || typeof file.data !== 'object' || !file.data) throw badRequest('This is not a backup file from this app');
  if ((file.version ?? 0) > VERSION) throw badRequest('This backup is from a newer version of the app');
  for (const [key] of TABLES) {
    const rows = (file.data as Record<string, unknown>)[key];
    if (rows !== undefined && !Array.isArray(rows)) throw badRequest(`Backup section "${key}" is malformed`);
  }
  await writeBackup(db, userId, backupDir, 'before-restore');
  const counts: Record<string, number> = {};
  await db.transaction(async (tx) => {
    for (const [, table] of [...TABLES].reverse()) await tx.delete(table).where(eq(table.userId, userId));
    for (const [key, table] of TABLES) {
      const rows = ((file.data as Record<string, unknown>)[key] as Record<string, unknown>[] | undefined) ?? [];
      counts[key] = rows.length;
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200).map((r) => ({ ...r, userId }));
        if (chunk.length) await tx.insert(table).values(chunk as never);
      }
    }
  });
  return counts;
}

/** Writes backup-YYYY-MM-DD.json (one per day, newest wins) and keeps the 30 most recent. */
export async function writeBackup(db: Database, userId: string, dir: string, tag?: string) {
  fs.mkdirSync(dir, { recursive: true });
  const name = tag ? `backup-${todayISO()}-${tag}-${Date.now()}.json` : `backup-${todayISO()}.json`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(await exportAll(db, userId), null, 1));
  const all = fs.readdirSync(dir).filter((f) => /^backup-.*\.json$/.test(f)).sort();
  for (const old of all.slice(0, Math.max(0, all.length - 30))) fs.rmSync(path.join(dir, old), { force: true });
  return file;
}

export function latestBackup(dir: string): { file: string; at: string } | null {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => /^backup-.*\.json$/.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtime })).sort((a, b) => b.t.getTime() - a.t.getTime());
  return files[0] ? { file: path.join(dir, files[0].f), at: files[0].t.toISOString() } : null;
}

// ---- CSV ----

function csv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v == null) return '';
    let s = String(v);
    // Neutralize spreadsheet formula injection from user-entered text.
    if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
const dollars = (c: number | null | undefined) => (c == null ? null : (c / 100).toFixed(2));
const pct = (ppm: number | null | undefined) => (ppm == null ? null : (ppm / 10_000).toFixed(4));

export const CSV_EXPORTS = ['accounts', 'balances', 'transactions', 'expenses', 'income'] as const;

export async function exportCsv(db: Database, userId: string, which: (typeof CSV_EXPORTS)[number]): Promise<string> {
  const b = await exportAll(db, userId);
  const types = new Map(b.data.accountTypes.map((t) => [t.id as string, t]));
  const accts = new Map(b.data.accounts.map((a) => [a.id as string, a]));
  const cats = new Map(b.data.budgetCategories.map((c) => [c.id as string, c]));
  const an = (id: unknown) => (accts.get(id as string)?.name as string) ?? '';
  switch (which) {
    case 'accounts':
      return csv([
        ['Account', 'Type', 'Group', 'Institution', 'Balance', 'Balance as of', 'Rate %', 'Money put in (you)', 'Money put in (employer)', 'Credit limit', 'Pay off by'],
        ...b.data.accounts.map((a) => {
          const t = types.get(a.typeId as string);
          return [a.name as string, t?.label as string, t?.category as string, a.institution as string, dollars(a.balanceCents as number),
            a.balanceAsOf as string, pct(a.ratePpm as number), dollars(a.contributedCents as number), dollars(a.employerContributedCents as number),
            dollars(a.creditLimitCents as number), a.payoffTargetOn as string];
        }),
      ]);
    case 'balances':
      return csv([
        ['Date', 'Account', 'Balance', 'Money put in (you)', 'Money put in (employer)', 'Source', 'Note'],
        ...[...b.data.balanceSnapshots].sort((x, y) => String(x.asOf).localeCompare(String(y.asOf)))
          .map((s) => [s.asOf as string, an(s.accountId), dollars(s.balanceCents as number), dollars(s.contributedCents as number),
            dollars(s.employerContributedCents as number), s.source as string, s.note as string]),
      ]);
    case 'transactions':
      return csv([
        ['Date', 'Account', 'Type', 'Amount', 'Note'],
        ...b.data.transactions.map((t) => [t.occurredOn as string, an(t.accountId), t.kind as string, dollars(t.amountCents as number), t.note as string]),
      ]);
    case 'expenses':
      return csv([
        ['Date', 'Category', 'Group', 'Amount', 'Note'],
        ...[...b.data.expenses].sort((x, y) => String(x.occurredOn).localeCompare(String(y.occurredOn))).map((e) => {
          const c = cats.get(e.categoryId as string);
          return [e.occurredOn as string, (c?.name as string) ?? 'Uncategorized', c?.group as string, dollars(e.amountCents as number), e.note as string];
        }),
      ]);
    case 'income':
      return csv([
        ['Source', 'Take-home per paycheck', 'Frequency', 'Next pay date', 'Notes'],
        ...b.data.incomeSources.map((i) => [i.name as string, dollars(i.amountCents as number), i.frequency as string, i.nextPayOn as string, i.notes as string]),
      ]);
  }
}
