import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ACCOUNT_CATEGORIES, CATEGORY_LABEL, formatMoney, todayISO } from '@pfa/core';
import { api } from '../lib/api';
import { useAccountRows, useWrite } from '../lib/data';
import { relativeAge } from '../lib/format';
import { MoneyInput } from '../components/MoneyInput';
import { Empty, ErrorState, Loading } from '../components/States';
import { useToast } from '../components/Toast';
import { AccountGlyph } from '../components/Glyph';

/**
 * The monthly routine: every account on one screen, type the new balances, save once.
 * Blank means "unchanged". Enter jumps to the next account.
 */
export function QuickUpdate({ onDone, embedded }: { onDone?: () => void; embedded?: boolean } = {}) {
  const { rows, isLoading, error } = useAccountRows();
  const [asOf, setAsOf] = useState(todayISO());
  const [values, setValues] = useState<Record<string, number | null>>({});
  const toast = useToast();
  const nav = useNavigate();
  const save = useWrite(api.bulkSnapshots);

  const ordered = useMemo(
    () => (rows ? ACCOUNT_CATEGORIES.flatMap((c) => rows.filter((r) => r.type.category === c)) : []),
    [rows],
  );
  const changes = ordered.filter((r) => values[r.id] != null && values[r.id] !== r.balanceCents);
  const confirmed = ordered.filter((r) => values[r.id] != null && values[r.id] === r.balanceCents);

  if (error) return <ErrorState error={error} />;
  if (isLoading || !rows) return <Loading />;
  if (!rows.length) return <Empty title="No accounts to update" action={<Link className="btn primary" to="/accounts">Add accounts</Link>} />;

  const focusNext = (i: number) => {
    const next = document.querySelector<HTMLInputElement>(`[data-qu="${i + 1}"] input`);
    next?.focus();
  };

  const submit = () => {
    const items = [...changes, ...confirmed].map((r) => ({ accountId: r.id, balanceCents: values[r.id]! }));
    if (!items.length) return;
    save.mutate({ asOf, items }, {
      onSuccess: (res) => { toast(`Updated ${res.updated} account${res.updated === 1 ? '' : 's'}`); if (onDone) onDone(); else nav('/'); },
    });
  };

  let lastCat = '';
  return (
    <>
      <div className="page-head" style={embedded ? { display: 'none' } : undefined}>
        <div>
          <h1>Update balances</h1>
          <p>Type today's balance for each account you checked. Leave the rest blank. Every update is kept in history.</p>
        </div>
        <div className="row">
          <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>As of
            <input type="date" value={asOf} max={todayISO()} onChange={(e) => setAsOf(e.target.value)} style={{ width: 170 }} />
          </label>
        </div>
      </div>

      {save.error && <div className="error-box" style={{ marginBottom: 12 }}>{(save.error as Error).message}</div>}

      <div className="card" style={{ padding: 0 }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Account</th><th className="r">Last balance</th><th className="r">Updated</th><th className="r" style={{ width: 200 }}>New balance</th><th className="r" style={{ width: 130 }}>Change</th></tr>
            </thead>
            <tbody>
              {ordered.map((r, i) => {
                const v = values[r.id];
                const delta = v != null ? v - r.balanceCents : null;
                const head = r.type.category !== lastCat;
                lastCat = r.type.category;
                const age = relativeAge(r.balanceAsOf);
                const good = delta != null && (r.type.class === 'asset' ? delta > 0 : delta < 0);
                return (
                  <FragmentRow key={r.id} head={head ? CATEGORY_LABEL[r.type.category] : null}>
                    <tr className={`qu-row${delta ? ' changed' : ''}`} data-qu={i}>
                      <td><div className="name-cell"><AccountGlyph account={r} size={34} /><div><div style={{ fontWeight: 500 }}>{r.name}</div><div className="small muted">{r.type.label}</div></div></div></td>
                      <td className="r num">{formatMoney(r.balanceCents)}</td>
                      <td className="r"><span className={`tag ${age.tone}`}>{age.text}</span></td>
                      <td className="r">
                        <MoneyInput value={v ?? null} placeholder="Unchanged" ariaLabel={`New balance for ${r.name}`}
                          onChange={(c) => setValues((s) => ({ ...s, [r.id]: c }))} onEnter={() => focusNext(i)} />
                      </td>
                      <td className={`r num ${delta ? (good ? 'delta-pos' : 'delta-neg') : 'muted'}`}>
                        {delta == null ? '' : delta === 0 ? 'Same' : formatMoney(delta, { sign: true })}
                        {delta != null && r.balanceCents > 0 && Math.abs(delta) > r.balanceCents * 0.5 && (
                          <div><span className="tag warn" title="More than a 50% change. Check for a missing or extra digit.">Double-check</span></div>
                        )}
                      </td>
                    </tr>
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        <span className="small muted">
          {changes.length} changed{confirmed.length ? `, ${confirmed.length} confirmed unchanged` : ''}
        </span>
        {embedded ? <button onClick={onDone}>Skip this step</button> : <Link className="btn" to="/">Cancel</Link>}
        <button className="primary" onClick={submit} disabled={save.isPending || changes.length + confirmed.length === 0}>
          {save.isPending ? 'Saving…' : `Save ${changes.length + confirmed.length || ''} update${changes.length + confirmed.length === 1 ? '' : 's'}`}
        </button>
      </div>
    </>
  );
}

function FragmentRow({ head, children }: { head: string | null; children: ReactNode }) {
  return (
    <>
      {head && <tr className="group"><td colSpan={5}>{head}</td></tr>}
      {children}
    </>
  );
}
