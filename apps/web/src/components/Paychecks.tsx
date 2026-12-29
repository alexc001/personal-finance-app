import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatDate, formatMoney, paycheckStats, todayISO, type IncomeDTO, type PendingPaycheckDTO } from '@pfa/core';
import { api, ApiError } from '../lib/api';
import { useAccountRows, usePaychecks, usePendingPaychecks, useWrite } from '../lib/data';
import { AccountGlyph, Glyph } from './Glyph';
import { MoneyInput } from './MoneyInput';
import { useAddTransaction } from './TransactionDialog';
import { useToast } from './Toast';

/** "Payday! How much landed?" for each variable paycheck whose date has come. */
export function PaycheckPrompt() {
  const pending = usePendingPaychecks();
  if (!pending.data?.length) return null;
  return <div className="stack" style={{ gap: 10 }}>{pending.data.map((p) => <PromptRow key={`${p.incomeId}:${p.payDate}`} p={p} />)}</div>;
}

function PromptRow({ p }: { p: PendingPaycheckDTO }) {
  const { rows } = useAccountRows();
  const toast = useToast();
  const open = useAddTransaction();
  const [amount, setAmount] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const acct = rows?.find((a) => a.id === p.accountId);
  const today = todayISO();
  const save = useWrite(() => api.receipt({ incomeId: p.incomeId, amountCents: amount ?? 0, occurredOn: p.payDate <= today ? p.payDate : today, payDate: p.payDate }));
  const skip = useWrite(() => api.skipPaycheck(p.incomeId, p.payDate));
  const submit = () => {
    if (!amount) { setErr('Enter the amount'); return; }
    if (!acct) { open({ mode: 'paid', incomeId: p.incomeId, payDate: p.payDate, amountCents: amount }); return; }
    save.mutate(undefined, { onSuccess: () => toast(`Recorded ${formatMoney(amount)} paycheck`), onError: (e) => setErr(e instanceof ApiError ? e.message : 'Could not save') });
  };
  return (
    <div className="card payday">
      <Glyph icon="💼" tint="var(--good)" size={46} />
      <div className="payday-text">
        <b>Payday · {p.name}</b>
        <span className="small muted">
          {formatDate(p.payDate, 'short')} · How much landed{acct ? <> in <AccountGlyph account={acct} size={15} /> {acct.name}</> : ''}?
          {' '}Minimum {formatMoney(p.minimumCents, { decimals: 0 })}{p.averageCents ? `, usually about ${formatMoney(p.averageCents, { decimals: 0 })}` : ''}.
        </span>
        {err && <span className="small gain-neg">{err}</span>}
      </div>
      <div className="payday-input"><MoneyInput value={amount} onChange={setAmount} placeholder={(p.averageCents ?? p.minimumCents) / 100 + ''} ariaLabel={`Amount of ${p.name} paycheck`} onEnter={submit} /></div>
      <button className="primary" onClick={submit} disabled={save.isPending}>Save</button>
      <button className="ghost small" onClick={() => skip.mutate(undefined, { onSuccess: () => toast('Skipped') })} title="No paycheck that day, or you already entered it">Skip</button>
    </div>
  );
}

/** Each variable paycheck over time against your minimum, with totals. */
export function PaycheckHistory({ sources }: { sources: IncomeDTO[] }) {
  const pays = usePaychecks();
  const open = useAddTransaction();
  const [sel, setSel] = useState(sources[0]?.id ?? '');
  const src = sources.find((s) => s.id === sel) ?? sources[0];
  if (!src) return null;
  const year = todayISO().slice(0, 4);
  const mine = (pays.data ?? []).filter((p) => p.incomeId === src.id);
  const last = mine.slice(0, 14).reverse();
  const ytd = mine.filter((p) => p.occurredOn.startsWith(year)).map((p) => p.amountCents);
  const stats = paycheckStats(ytd, src.amountCents);
  const data = last.map((p) => ({ d: formatDate(p.payDate ?? p.occurredOn, 'short'), v: p.amountCents / 100, above: p.amountCents >= src.amountCents }));
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>💼 Paychecks</h2><span className="small muted">What actually landed each payday, against your {formatMoney(src.amountCents, { decimals: 0 })} minimum.</span></div>
        <div className="row" style={{ gap: 8 }}>
          {sources.length > 1 && <select value={src.id} onChange={(e) => setSel(e.target.value)} aria-label="Income source">{sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
          <button onClick={() => open({ mode: 'paid', incomeId: src.id })}>Record a paycheck</button>
        </div>
      </div>
      {stats ? (
        <div className="pay-stats">
          <div><span>Average</span><b>{formatMoney(stats.averageCents, { decimals: 0 })}</b></div>
          <div><span>Total in {year}</span><b>{formatMoney(stats.totalCents, { decimals: 0 })}</b></div>
          <div><span>Above your minimum</span><b className="gain-pos">+{formatMoney(stats.aboveMinimumCents, { decimals: 0 })}</b></div>
          <div><span>Highest / lowest</span><b>{formatMoney(stats.highCents, { decimals: 0 })} / {formatMoney(stats.lowCents, { decimals: 0 })}</b></div>
        </div>
      ) : null}
      {data.length ? (
        <div style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 16, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="d" tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v: number) => formatMoney(v * 100, { compact: true })} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} width={52} />
              <Tooltip cursor={{ fill: 'var(--panel-2)' }} content={({ active, payload }) => {
                const p = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
                if (!p) return null;
                const diff = Math.round(p.v * 100) - src.amountCents;
                return <div className="chart-tip"><div className="t">{p.d}</div><div className="v">{formatMoney(p.v * 100)}</div><div className={`small ${diff >= 0 ? 'gain-pos' : 'gain-neg'}`}>{diff >= 0 ? '+' : '−'}{formatMoney(Math.abs(diff))} vs minimum</div></div>;
              }} />
              <ReferenceLine y={src.amountCents / 100} stroke="var(--ink-3)" strokeDasharray="5 4" label={{ value: 'minimum', position: 'insideTopRight', fill: 'var(--ink-3)', fontSize: 12 }} />
              <Bar dataKey="v" fill="var(--good)" radius={[5, 5, 0, 0]} maxBarSize={44} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : <p className="muted small" style={{ margin: 0 }}>No paychecks recorded yet. On each payday you’ll be asked for the amount, or use “Record a paycheck”.</p>}
    </div>
  );
}
