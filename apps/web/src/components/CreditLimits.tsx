import { useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { compareSnapshotsDesc, formatDate, formatMoney, limitOn, todayISO, type AccountDetailDTO, type CreditLimitDTO } from '@pfa/core';
import { api } from '../lib/api';
import { useWrite } from '../lib/data';
import { ConfirmDialog, Dialog } from './Dialog';
import { Icon } from './Icon';
import { MoneyInput } from './MoneyInput';
import { useToast } from './Toast';

const pct = (x: number) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0)}%`;

interface Point { date: string; balance: number; limit: number; u: number }

/** Credit used over time: each day's balance against the limit in force that day. */
function useUtilization(a: AccountDetailDTO): Point[] {
  return useMemo(() => {
    const perDay = new Map<string, number>();
    for (const s of [...a.snapshots].sort(compareSnapshotsDesc)) if (!perDay.has(s.asOf)) perDay.set(s.asOf, s.balanceCents);
    const balances = [...perDay.entries()].sort((x, y) => x[0].localeCompare(y[0]));
    if (!balances.length || !a.limits.length) return [];
    const first = balances[0]![0];
    // Plot at every balance date and every limit change after the first balance, plus today.
    const dates = [...new Set([...balances.map((b) => b[0]), ...a.limits.map((l) => l.effectiveOn).filter((d) => d > first), todayISO()])].sort();
    const out: Point[] = [];
    let bi = 0;
    for (const d of dates) {
      while (bi + 1 < balances.length && balances[bi + 1]![0] <= d) bi++;
      const limit = limitOn(a.limits, d);
      if (!limit) continue;
      const balance = Math.max(0, balances[bi]![1]);
      out.push({ date: d, balance, limit, u: balance / limit });
    }
    return out;
  }, [a.snapshots, a.limits]);
}

export function CreditLimitCard({ a }: { a: AccountDetailDTO }) {
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<CreditLimitDTO | null>(null);
  const toast = useToast();
  const del = useWrite((id: string) => api.deleteCreditLimit(id));
  const data = useUtilization(a);
  const newestFirst = [...a.limits].reverse();
  const latest = a.limits.at(-1);
  const prior = a.limits.at(-2);
  const bal = Math.max(0, a.balanceCents);
  const changes = a.limits.filter((l, i) => i > 0 && l.effectiveOn > a.limits[0]!.effectiveOn);

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Credit limit history</h2>
          {latest && prior && latest.limitCents !== prior.limitCents && a.limits.length > 1 && (
            <p className="small muted" style={{ margin: '2px 0 0' }}>
              At today's balance, {latest.limitCents > prior.limitCents ? 'the raise' : 'the cut'} takes credit used from{' '}
              <b className="mono">{pct(bal / prior.limitCents)}</b> to <b className="mono">{latest.limitCents ? pct(bal / latest.limitCents) : '—'}</b>.
            </p>
          )}
        </div>
        <button onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Record a change</button>
      </div>

      {data.length >= 2 && changes.length > 0 && (
        <div className="chart chart-sm" style={{ marginBottom: 12 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 22, right: 12, bottom: 0, left: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="date" tickFormatter={(d) => formatDate(d, 'short')} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={40} />
              <YAxis tickFormatter={(v) => `${Math.round(v * 100)}%`} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} width={44}
                domain={[0, (max: number) => Math.max(0.35, Math.ceil(max * 10) / 10)]} />
              <ReferenceLine y={0.3} stroke="var(--warn)" strokeDasharray="4 4" label={{ value: '30%', position: 'insideTopRight', fill: 'var(--ink-3)', fontSize: 11 }} />
              <ReferenceLine y={0.1} stroke="var(--good)" strokeDasharray="4 4" label={{ value: '10%', position: 'insideTopRight', fill: 'var(--ink-3)', fontSize: 11 }} />
              {changes.map((l) => (
                <ReferenceLine key={l.id} x={l.effectiveOn} stroke="var(--ink-3)" strokeDasharray="2 3"
                  label={{ value: `Limit ${formatMoney(l.limitCents, { decimals: 0 })}`, position: l.effectiveOn >= data.at(-1)!.date ? 'insideTopRight' : 'insideTopLeft', fill: 'var(--ink-2)', fontSize: 11 }} />
              ))}
              <Tooltip cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }} content={({ active, payload }) => {
                const p = active && (payload?.[0]?.payload as Point | undefined);
                if (!p) return null;
                return (
                  <div className="chart-tip">
                    <div className="t">{formatDate(p.date)}</div>
                    <div>Credit used <span className="v">{pct(p.u)}</span></div>
                    <div className="muted"><span className="mono">{formatMoney(p.balance)}</span> of <span className="mono">{formatMoney(p.limit, { decimals: 0 })}</span></div>
                  </div>
                );
              }} />
              <Line type="stepAfter" dataKey="u" stroke="var(--accent)" strokeWidth={2}
                dot={(props: { cx?: number; cy?: number; index?: number }) => props.index === data.length - 1 && props.cx != null && props.cy != null
                  ? <g key="now"><circle cx={props.cx} cy={props.cy} r={5} fill="var(--accent)" stroke="var(--panel)" strokeWidth={2} />
                      <text x={props.cx - 10} y={props.cy + 4} textAnchor="end" fontSize={12} fontWeight={600} fill="var(--ink)">{pct(data.at(-1)!.u)} now</text></g>
                  : <g key={props.index} />} activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--panel)' }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      {a.limits.length === 0 ? (
        <div className="empty small" style={{ padding: '24px 12px' }}>Add your credit limit with Edit, or record past changes here.</div>
      ) : (
        <div className="limit-list">
          {newestFirst.map((l, i) => {
            const before = newestFirst[i + 1];
            const diff = before ? l.limitCents - before.limitCents : 0;
            return (
              <div key={l.id} className="limit-row">
                <span className={`limit-ico ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`} aria-hidden="true">{!before ? '🏁' : diff > 0 ? '⬆' : diff < 0 ? '⬇' : '•'}</span>
                <div className="grow">
                  <div>
                    {!before ? <>Starting limit <b className="mono">{formatMoney(l.limitCents, { decimals: 0 })}</b></>
                      : <>{diff > 0 ? 'Raised' : diff < 0 ? 'Lowered' : 'Set'} <span className="mono muted">{formatMoney(before.limitCents, { decimals: 0 })}</span> → <b className="mono">{formatMoney(l.limitCents, { decimals: 0 })}</b>
                        {diff !== 0 && <span className={`tag ${diff > 0 ? 'good' : 'warn'}`} style={{ marginLeft: 8 }}>{formatMoney(diff, { sign: true, decimals: 0 })}{before.limitCents ? ` · ${diff > 0 ? '+' : ''}${Math.round((diff / before.limitCents) * 100)}%` : ''}</span>}</>}
                  </div>
                  <div className="small muted">{formatDate(l.effectiveOn)}{l.note ? ` · ${l.note}` : ''}</div>
                </div>
                {a.limits.length > 1 && (
                  <button className="icon ghost danger" aria-label="Delete this change" title="Delete" onClick={() => setDeleting(l)}><Icon name="trash" size={15} /></button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {adding && <LimitDialog a={a} onClose={() => setAdding(false)} />}
      <ConfirmDialog open={!!deleting} title="Delete this limit change?" busy={del.isPending} onClose={() => setDeleting(null)}
        message={deleting ? <>The {formatMoney(deleting.limitCents, { decimals: 0 })} limit from {formatDate(deleting.effectiveOn)} will be removed from the history. If it was the newest, the card goes back to the one before it.</> : null}
        onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => { setDeleting(null); toast('Removed'); } })} />
    </div>
  );
}

function LimitDialog({ a, onClose }: { a: AccountDetailDTO; onClose: () => void }) {
  const [limit, setLimit] = useState<number | null>(null);
  const [on, setOn] = useState(todayISO());
  const [note, setNote] = useState('');
  const toast = useToast();
  const save = useWrite(() => api.addCreditLimit(a.id, { limitCents: limit ?? 0, effectiveOn: on, note: note.trim() || null }));
  const was = limitOn(a.limits, on);
  const bal = Math.max(0, a.balanceCents);
  const submit = () => limit != null && save.mutate(undefined, { onSuccess: () => { toast('Limit change recorded'); onClose(); } });
  return (
    <Dialog open title="Record a limit change" onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={limit == null || save.isPending} onClick={submit}>Save</button></>}>
      <div className="form-grid">
        {save.error && <div className="error-box full">{(save.error as Error).message}</div>}
        <label className="field">New limit<MoneyInput value={limit} onChange={setLimit} autoFocus onEnter={submit} /></label>
        <label className="field">Took effect<input type="date" value={on} max={todayISO()} onChange={(e) => setOn(e.target.value)} /></label>
        <label className="field full">Note <span className="hint">Optional, e.g. "Asked for it" or "Automatic review"</span><input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
        {limit != null && limit > 0 && (
          <p className="small muted full" style={{ margin: 0 }}>
            {was != null && <>Was {formatMoney(was, { decimals: 0 })} on that date. </>}
            At today's balance of {formatMoney(bal)}, credit used would be <b className="mono">{pct(bal / limit)}</b>{was ? <> (from {pct(bal / was)})</> : null}.
          </p>
        )}
      </div>
    </Dialog>
  );
}
