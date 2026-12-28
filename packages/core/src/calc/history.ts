import type { AccountClass } from '../catalog';
import type { ISODate } from '../dates';
import type { Cents } from '../money';

export interface SnapshotLike {
  accountId: string;
  asOf: ISODate;
  balanceCents: Cents;
  createdAt?: string;
}

/**
 * Orders snapshots so the "current" one wins: later date first, and for the same date the most
 * recently entered first. History is never overwritten; corrections are new rows.
 */
export function compareSnapshotsDesc(a: SnapshotLike, b: SnapshotLike): number {
  if (a.asOf !== b.asOf) return a.asOf < b.asOf ? 1 : -1;
  return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
}

/** Latest snapshot per account (by date, then entry time). */
export function latestByAccount<T extends SnapshotLike>(snapshots: T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const s of [...snapshots].sort(compareSnapshotsDesc)) {
    if (!out.has(s.accountId)) out.set(s.accountId, s);
  }
  return out;
}

/** Balance of one account on a given day: the latest snapshot dated on or before it, or null if none yet. */
export function balanceOn(snapshots: SnapshotLike[], date: ISODate): Cents | null {
  let best: SnapshotLike | null = null;
  for (const s of snapshots) {
    if (s.asOf > date) continue;
    if (!best || compareSnapshotsDesc(s, best) < 0) best = s;
  }
  return best ? best.balanceCents : null;
}

export interface NetWorthPoint {
  date: ISODate;
  assetsCents: Cents;
  liabilitiesCents: Cents;
  netWorthCents: Cents;
}

/**
 * Net worth on each requested date. Accounts with no snapshot yet on a date count as zero.
 * Liabilities are stored as positive balances and subtracted here, in one place.
 */
export function netWorthSeries(
  accounts: { id: string; class: AccountClass }[],
  snapshots: SnapshotLike[],
  dates: ISODate[],
): NetWorthPoint[] {
  const byAccount = new Map<string, SnapshotLike[]>();
  for (const s of snapshots) {
    const list = byAccount.get(s.accountId);
    if (list) list.push(s);
    else byAccount.set(s.accountId, [s]);
  }
  return dates.map((date) => {
    let assets = 0;
    let liabilities = 0;
    for (const a of accounts) {
      const bal = balanceOn(byAccount.get(a.id) ?? [], date) ?? 0;
      if (a.class === 'asset') assets += bal;
      else liabilities += bal;
    }
    return { date, assetsCents: assets, liabilitiesCents: liabilities, netWorthCents: assets - liabilities };
  });
}

/** Distinct snapshot dates plus `today`, sorted ascending. A sensible x-axis for history charts. */
export function historyDates(snapshots: SnapshotLike[], today: ISODate): ISODate[] {
  const set = new Set(snapshots.map((s) => s.asOf).filter((d) => d <= today));
  set.add(today);
  return [...set].sort();
}
