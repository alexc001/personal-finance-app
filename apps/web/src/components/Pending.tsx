import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { expectedBankBalance, formatDate, formatMoney, todayISO, type AccountDTO, type ClearableDTO } from '@pfa/core';
import { api } from '../lib/api';
import { useWrite } from '../lib/data';
import { Dialog } from './Dialog';
import { MoneyInput } from './MoneyInput';
import { useToast } from './Toast';

const keyOf = (c: ClearableDTO) => `${c.source}:${c.id}:${c.side}`;
const isPending = (c: ClearableDTO, today = todayISO()) => c.clearOn === null || c.clearOn > today;

export const useClearables = (accountId: string) =>
  useQuery({ queryKey: ['clearables', accountId], queryFn: () => api.clearables(accountId), enabled: !!accountId });

/** What your bank's app should show right now: your balance without the items still in flight. */
export function bankShows(a: Pick<AccountDTO, 'balanceCents' | 'pendingCents'>) {
  return a.balanceCents - a.pendingCents;
}

/** "−$500 pending · bank shows ≈ $4,800" — nothing when nothing is in flight. */
export function PendingLine({ a, className = 'small muted' }: { a: AccountDTO; className?: string }) {
  if (!a.pendingCount) return null;
  return (
    <span className={className} title="Transactions you've recorded that your bank hasn't cleared yet">
      <span className="tag warn" style={{ marginRight: 6 }}>⏳ {a.pendingCount} pending</span>
      {formatMoney(a.pendingCents, { sign: true })} · bank shows ≈ {formatMoney(bankShows(a))}
    </span>
  );
}

function ClearWhen({ c }: { c: ClearableDTO }) {
  if (c.mode === 'pending' || c.clearOn === null) return <span className="tag warn">Not cleared yet</span>;
  if (c.clearOn > todayISO()) return <span className="tag">Clears ≈ {formatDate(c.clearOn, 'short')}</span>;
  return <span className="tag good">Cleared {formatDate(c.clearOn, 'short')}</span>;
}

/** The account's in-flight transactions, with a one-tap "Cleared" and the bank-matching dialog. */
export function PendingCard({ a, isDebt }: { a: AccountDTO; isDebt: boolean }) {
  const q = useClearables(a.id);
  const [matching, setMatching] = useState(false);
  const toast = useToast();
  const setClear = useWrite((c: ClearableDTO) => api.setClear({ source: c.source, id: c.id, side: c.side, mode: 'cleared' }));
  const pending = (q.data ?? []).filter((c) => isPending(c));
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Not cleared yet {pending.length > 0 && <span className="tag warn">{pending.length}</span>}</h2>
          <p className="small muted" style={{ margin: '2px 0 0' }}>
            {pending.length
              ? <>Counted here already, but your bank's app won't show them until they clear. Bank should show ≈ <b className="mono">{formatMoney(bankShows(a))}</b>.</>
              : 'Everything you recorded has cleared, so this matches what your bank shows.'}
          </p>
        </div>
        <button className="primary" onClick={() => setMatching(true)}>🏦 Match with bank</button>
      </div>
      {pending.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th className="hide-sm">Date</th><th>What</th><th className="r">Amount</th><th className="hide-sm">Status</th><th /></tr></thead>
            <tbody>
              {pending.map((c) => (
                <tr key={keyOf(c)}>
                  <td className="nowrap hide-sm">{formatDate(c.occurredOn, 'short')}</td>
                  <td>{c.description}<div className="small muted show-sm">{formatDate(c.occurredOn, 'short')} · <ClearWhen c={c} /></div></td>
                  <td className="r num">{formatMoney(isDebt ? -c.deltaCents : c.deltaCents, { sign: true })}</td>
                  <td className="hide-sm"><ClearWhen c={c} /></td>
                  <td className="r">
                    <button className="small-btn" disabled={setClear.isPending}
                      onClick={() => setClear.mutate(c, { onSuccess: () => toast('Marked cleared') })}>✓ Cleared</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {matching && <ReconcileDialog a={a} isDebt={isDebt} onClose={() => setMatching(false)} />}
    </div>
  );
}

/**
 * Enter what the bank shows and tick what has cleared. Unticked items stay in flight on top of the bank's
 * number, so your balance keeps reflecting money you've already committed.
 */
export function ReconcileDialog({ a, isDebt, onClose }: { a: AccountDTO; isDebt: boolean; onClose: () => void }) {
  const q = useClearables(a.id);
  const toast = useToast();
  const [asOf, setAsOf] = useState(todayISO());
  const [bank, setBank] = useState<number | null>(null);
  const [ticked, setTicked] = useState<Record<string, boolean> | null>(null);
  // Default ticks: anything whose (estimated or confirmed) clear date has arrived by the bank date.
  useEffect(() => {
    if (q.data && ticked === null) setTicked(Object.fromEntries(q.data.map((c) => [keyOf(c), c.clearOn !== null && c.clearOn <= asOf])));
  }, [q.data, ticked, asOf]);
  const items = useMemo(() => (q.data ?? []).map((c) => ({ ...c, cleared: !!ticked?.[keyOf(c)] })), [q.data, ticked]);
  const expected = expectedBankBalance(a.balanceCents, items);
  const diff = bank == null ? null : bank - expected;
  const stillPending = items.filter((i) => !i.cleared).reduce((t, i) => t + i.deltaCents, 0);
  const save = useWrite(() => api.reconcile(a.id, {
    asOf, balanceCents: bank ?? 0,
    items: items.map((i) => ({ source: i.source, id: i.id, side: i.side, cleared: i.cleared })),
  }));
  const submit = () => bank != null && save.mutate(undefined, { onSuccess: () => { toast('Matched with your bank'); onClose(); } });
  const shown = (cents: number) => formatMoney(isDebt ? -cents : cents, { sign: true });

  return (
    <Dialog open wide title="Match with your bank" onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={bank == null || save.isPending} onClick={submit}>Save</button></>}>
      <div className="form-grid">
        {save.error && <div className="error-box full">{(save.error as Error).message}</div>}
        <label className="field">{isDebt ? 'Balance your bank shows (owed)' : 'Balance your bank shows'}
          <MoneyInput value={bank} onChange={setBank} autoFocus onEnter={submit} />
        </label>
        <label className="field">As of<input type="date" value={asOf} max={todayISO()} onChange={(e) => setAsOf(e.target.value)} /></label>
        <div className="full">
          <div className="small muted" style={{ marginBottom: 6 }}>
            {items.length ? 'Tick what already shows in your bank\'s app. Anything unticked stays pending on top of the bank\'s number.' : 'Nothing recorded since your last bank balance, so the bank\'s number becomes your balance.'}
          </div>
          {items.length > 0 && (
            <div className="checklist">
              {items.map((i) => (
                <label key={keyOf(i)} className="check-row">
                  <input type="checkbox" checked={i.cleared} onChange={(e) => setTicked({ ...(ticked ?? {}), [keyOf(i)]: e.target.checked })} />
                  <span className="nowrap small muted">{formatDate(i.occurredOn, 'short')}</span>
                  <span className="grow">{i.description}</span>
                  <span className="num">{shown(i.deltaCents)}</span>
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="full recon-sum">
          <div><span className="muted">Bank should show</span><b className="mono">{formatMoney(expected)}</b></div>
          <div><span className="muted">Still pending</span><b className="mono">{shown(stillPending)}</b></div>
          <div><span className="muted">Your balance after saving</span><b className="mono">{formatMoney((bank ?? expected) + stillPending)}</b></div>
          {diff !== null && (
            <div className={diff === 0 ? 'good' : 'warn'}>
              {diff === 0 ? '✓ Matches exactly' : <>Off by <b className="mono">{formatMoney(Math.abs(diff))}</b> — {(isDebt ? diff > 0 : diff < 0) ? 'the bank shows more spending than you recorded (a missing transaction?)' : 'the bank shows less than you recorded (a deposit you missed, or something you ticked hasn\'t cleared?)'}. Saving uses the bank's number.</>}
            </div>
          )}
        </div>
      </div>
    </Dialog>
  );
}
