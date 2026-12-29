import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  addMonths, dailyInterest, effectiveRatePpm, estimatedMinimum, formatDate, formatMoney, formatRate, monthsUntil, payoffWithPayment, simulatePayoff, todayISO, billTargets,
  type AccountPatch, type DebtForPlan, type PayoffStrategy, type StrategyResult,
} from '@pfa/core';
import { useAccountRows, useCategories, useRecurring, useWrite, type AccountRow } from '../lib/data';
import { api } from '../lib/api';
import { loanPayments, type LoanPayment } from '../lib/loans';
import { Dialog } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { MoneyInput } from '../components/MoneyInput';
import { Empty, ErrorState, Loading } from '../components/States';
import { AccountGlyph, InstitutionBadge } from '../components/Glyph';

const isFederal = (r: AccountRow) => r.type.key === 'student_loan_federal';
const STRAT: Record<PayoffStrategy, { label: string; sub: string; color: string }> = {
  avalanche: { label: 'Highest rate first', sub: 'Avalanche: least interest', color: 'var(--s-cash)' },
  snowball: { label: 'Smallest balance first', sub: 'Snowball: quick wins', color: 'var(--s-investment)' },
  minimums: { label: 'Just what you pay now', sub: 'The baseline, no extra', color: 'var(--ink-3)' },
};

export function Loans() {
  const { rows, isLoading, error } = useAccountRows();
  const bills = useRecurring();
  const today = todayISO();
  const debts = useMemo(() => (rows ?? []).filter((r) => r.type.class === 'liability' && r.balanceCents > 0), [rows]);
  const pay = useMemo(() => loanPayments(rows ?? [], bills.data ?? []), [rows, bills.data]);
  // Bills that look like loan payments (in the debt group) but don't pay anything down yet.
  const cats = useCategories();
  const debtCats = new Set((cats.data ?? []).filter((c) => c.group === 'debt').map((c) => c.id));
  const unlinked = (bills.data ?? []).filter((b) => debtCats.has(b.categoryId) && billTargets(b).length === 0 && !/mortgage/i.test(b.name));

  if (error) return <ErrorState error={error} />;
  if (isLoading || !rows) return <Loading />;
  if (!debts.length) {
    return (
      <>
        <div className="page-head"><div><h1>Loans</h1></div></div>
        <Empty title="No debts to track" action={<Link className="btn primary" to="/accounts">Add a loan or card</Link>}>Add student loans, car loans, a mortgage or credit cards as accounts and they'll show up here.</Empty>
      </>
    );
  }

  const withRate = debts.map((d) => ({ d, rate: effectiveRatePpm(d.ratePpm, d.promoRatePpm, d.promoEndsOn, today) }));
  const perDay = withRate.reduce((t, x) => t + dailyInterest(x.d.balanceCents, x.rate, x.d.type.dayCount), 0);
  const total = debts.reduce((t, d) => t + d.balanceCents, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Loans</h1>
          <p>Every loan and card in one place: what they cost each day and the fastest way out.</p>
        </div>
        <Link className="btn" to="/accounts/update">Update balances</Link>
      </div>
      <div className="stack">
        <LiveCounter debts={debts} perDay={perDay} total={total} />
        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <Breakdown rows={withRate} perDay={perDay} />
          <Milestones perDay={perDay} />
        </div>
        {unlinked.length > 0 && (
          <div className="banner info">
            <span>💡 Your loan payment bill{unlinked.length > 1 ? 's' : ''} {unlinked.map((b) => <b key={b.id}>{b.name}</b>).reduce<ReactNode[]>((acc, x, i) => (i ? [...acc, ', ', x] : [x]), [])} {unlinked.length > 1 ? "aren't" : "isn't"} linked to {unlinked.length > 1 ? 'any loans' : 'a loan'} yet.
              Open it on <Link to="/cash-flow">Income &amp; Bills</Link> and pick what it <b>Pays down</b> (one bill can cover several loans), so payments lower your balances and drive the payoff dates here.</span>
          </div>
        )}
        <Strategies debts={debts} today={today} pay={pay} />
        <LoanTable debts={debts} today={today} pay={pay} />
        <p className="small muted" style={{ margin: 0 }}>
          Interest is daily simple interest on the balances you entered (balance × rate ÷ 365.25 for federal student loans, ÷ 365 for the rest),
          using promo rates until they end. Payoff plans use monthly interest at APR ÷ 12. Your servicer's payoff quote is exact.
        </p>
      </div>
    </>
  );
}

/** The Loan Interest Watch counter: interest added since each balance was last updated, ticking live. */
function LiveCounter({ debts, perDay, total }: { debts: AccountRow[]; perDay: number; total: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const slow = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setInterval(() => setNow(Date.now()), slow ? 1000 : 200);
    return () => clearInterval(t);
  }, []);
  const today = todayISO();
  const accrued = debts.reduce((t, d) => {
    if (!d.balanceAsOf) return t;
    const start = Date.parse(`${d.balanceAsOf}T00:00:00`);
    const days = Math.max(0, (now - start) / 86_400_000);
    return t + dailyInterest(d.balanceCents, effectiveRatePpm(d.ratePpm, d.promoRatePpm, d.promoEndsOn, today), d.type.dayCount) * days;
  }, 0);
  const oldest = debts.map((d) => d.balanceAsOf).filter(Boolean).sort()[0];
  return (
    <div className="card hero hero-loans">
      <div>
        <div className="label">Interest added since your last balance updates{oldest ? ` (from ${formatDate(oldest, 'short')})` : ''}</div>
        <div className="big">{formatMoney(Math.round(accrued * 100) / 100, { decimals: 4 })}</div>
        <div className="delta">+{formatMoney(perDay / 24, { decimals: 3 })} an hour · +{formatMoney(perDay / 86_400, { decimals: 5 })} a second</div>
      </div>
      <div className="hero-split">
        <div><b>{formatMoney(total, { decimals: 0 })}</b><span>Total owed</span></div>
        <div><b>{formatMoney(perDay)}</b><span>Per day</span></div>
      </div>
    </div>
  );
}

function Breakdown({ rows, perDay }: { rows: { d: AccountRow; rate: number }[]; perDay: number }) {
  const items = rows.map(({ d, rate }) => ({ d, rate, day: dailyInterest(d.balanceCents, rate, d.type.dayCount) })).sort((a, b) => b.day - a.day);
  const max = items[0]?.day || 1;
  const top = [...rows].sort((a, b) => b.rate - a.rate)[0];
  const low = [...rows].filter((x) => x.rate > 0).sort((a, b) => a.rate - b.rate)[0];
  const lead = items[0];
  return (
    <div className="card">
      <div className="card-head"><div><h2>Who is adding the interest</h2><span className="small muted">Interest per day, largest first</span></div></div>
      <div className="stack" style={{ gap: 9 }}>
        {items.map(({ d, rate, day }) => (
          <div key={d.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(80px, 130px) minmax(0,1fr) 92px', gap: 10, alignItems: 'center', fontSize: 14 }}>
            <Link to={`/accounts/${d.id}`} style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--ink)' }} title={d.name}>{d.name}</Link>
            <div className="meter" style={{ marginTop: 0, height: 18, borderRadius: 5 }}>
              <span style={{ width: `${(day / max) * 100}%`, borderRadius: 5, background: isFederal(d) ? 'var(--s-cash)' : 'var(--s-debt)' }} />
            </div>
            <span className="mono" style={{ textAlign: 'right', fontSize: 13 }}>{formatMoney(day)}<span className="muted" style={{ display: 'block', fontSize: 11 }}>{perDay ? ((day / perDay) * 100).toFixed(0) : 0}% · {formatRate(rate)}</span></span>
          </div>
        ))}
      </div>
      <div className="chart-legend" style={{ marginTop: 12 }}>
        <span><i style={{ background: 'var(--s-cash)', height: 8 }} />Federal student loans</span>
        <span><i style={{ background: 'var(--s-debt)', height: 8 }} />Private loans & cards</span>
      </div>
      {lead && top && perDay > 0 && (
        <div className="tip" style={{ marginTop: 14 }}>
          <b>{lead.d.name}</b> is {((lead.day / perDay) * 100).toFixed(0)}% of your daily interest.
          {low && top.d.id !== low.d.id && <> Every $100 extra on <b>{top.d.name}</b> ({formatRate(top.rate)}) saves about {formatMoney(Math.round(100 * top.rate / 10_000))} a year in interest, versus {formatMoney(Math.round(100 * low.rate / 10_000))} on {low.d.name} ({formatRate(low.rate)}).</>}
        </div>
      )}
    </div>
  );
}

function Milestones({ perDay }: { perDay: number }) {
  const rows: [string, number][] = [['This week', 7], ['This month', 30.44], ['This year', 365.25], ['Next 5 years', 365.25 * 5]];
  return (
    <div className="card">
      <div className="card-head"><div><h2>If nothing is paid</h2><span className="small muted">Interest that piles up at today's balances</span></div></div>
      <div className="grid grid-halves">
        {rows.map(([k, d]) => (
          <div key={k} style={{ background: 'var(--panel-2)', borderRadius: 10, padding: '12px 14px' }}>
            <div className="mono gain-neg" style={{ fontSize: 20, fontWeight: 600 }}>{formatMoney(perDay * d, { decimals: 0 })}</div>
            <div className="small muted">{k}</div>
          </div>
        ))}
      </div>
      <p className="small muted" style={{ marginBottom: 0 }}>Promo rates are applied only while they last for the daily figure; these totals assume today's daily cost continues.</p>
    </div>
  );
}

function Strategies({ debts, today, pay }: { debts: AccountRow[]; today: string; pay: Map<string, LoanPayment> }) {
  const [extra, setExtra] = useState<number | null>(20_000);
  const [pick, setPick] = useState<PayoffStrategy>('avalanche');
  const plan: DebtForPlan[] = debts.map((d) => ({
    id: d.id, name: d.name, balanceCents: d.balanceCents, aprPpm: d.ratePpm ?? 0,
    promoPpm: d.promoRatePpm, promoMonths: d.promoEndsOn && d.promoRatePpm != null ? monthsUntil(today, d.promoEndsOn) : 0,
    minPaymentCents: pay.get(d.id)?.cents ?? estimatedMinimum(d.balanceCents, d.ratePpm ?? 0),
  }));
  const estimated = debts.filter((d) => !pay.has(d.id));
  const results = useMemo(() => {
    const r = {} as Record<PayoffStrategy, StrategyResult>;
    for (const s of ['avalanche', 'snowball', 'minimums'] as const) r[s] = simulatePayoff(plan, extra ?? 0, s, today);
    return r;
  }, [JSON.stringify(plan), extra, today]); // eslint-disable-line react-hooks/exhaustive-deps
  const minTotal = plan.reduce((t, d) => t + d.minPaymentCents, 0);
  const longest = Math.max(...Object.values(results).map((r) => r.balances.length));
  const data = Array.from({ length: longest }, (_, i) => ({
    i, date: addMonths(today, i),
    avalanche: (results.avalanche.balances[i] ?? 0) / 100,
    snowball: (results.snowball.balances[i] ?? 0) / 100,
    minimums: (results.minimums.balances[i] ?? 0) / 100,
  })).filter((_, i, a) => a.length <= 240 || i % 2 === 0 || i === a.length - 1);
  const chosen = results[pick];

  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Payoff strategies</h2><span className="small muted">Your current payments ({formatMoney(minTotal)}/mo), plus an extra amount aimed at one debt at a time</span></div>
        <label className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>Extra each month
          <span style={{ width: 140 }}><MoneyInput value={extra} onChange={setExtra} /></span>
        </label>
      </div>
      {estimated.length > 0 && (
        <div className="banner" style={{ marginBottom: 14 }}>
          <span>Estimated minimums for {estimated.map((d) => d.name).slice(0, 4).join(', ')}{estimated.length > 4 ? ` and ${estimated.length - 4} more` : ''}. Link your payment bills or use “Fill in loan details” below for an exact plan.</span>
        </div>
      )}
      <div className="grid strategy-grid" style={{ marginBottom: 16 }}>
        {(['avalanche', 'snowball', 'minimums'] as const).map((s) => {
          const r = results[s];
          const saved = results.minimums.totalInterestCents - r.totalInterestCents;
          return (
            <button key={s} onClick={() => setPick(s)} aria-pressed={pick === s} className="card"
              style={{ textAlign: 'left', display: 'block', padding: 16, borderColor: pick === s ? 'var(--accent)' : undefined, boxShadow: pick === s ? '0 0 0 1px var(--accent)' : undefined }}>
              <div className="row" style={{ gap: 8 }}><span className="dot" style={{ background: STRAT[s].color }} /><b>{STRAT[s].label}</b></div>
              <div className="small muted">{STRAT[s].sub}</div>
              <div className="mono" style={{ fontSize: 20, fontWeight: 600, marginTop: 10 }}>{r.stalled ? 'Never' : formatDate(r.payoffDate!, 'short') + ' ' + r.payoffDate!.slice(0, 4)}</div>
              <div className="small muted">{r.stalled ? 'Payments don’t cover the interest' : `Debt-free in ${Math.floor(r.months / 12)}y ${r.months % 12}m`}</div>
              <div className="small" style={{ marginTop: 6 }}>Interest <b className="mono">{formatMoney(r.totalInterestCents, { decimals: 0 })}</b>
                {s !== 'minimums' && saved > 0 && <span className="gain-pos"> · saves {formatMoney(saved, { decimals: 0 })}</span>}</div>
            </button>
          );
        })}
      </div>
      <div className="chart" style={{ height: 260 }}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="date" tickFormatter={(d) => `${formatDate(d, 'short').split(' ')[0]} ${String(d).slice(2, 4)}`} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={50} />
            <YAxis tickFormatter={(v) => formatMoney(v * 100, { compact: true })} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
            <Tooltip content={({ active, payload }) => {
              const p = active && (payload?.[0]?.payload as { date: string; avalanche: number; snowball: number; minimums: number } | undefined);
              if (!p) return null;
              return (
                <div className="chart-tip">
                  <div className="t">{formatDate(p.date)}</div>
                  {(['avalanche', 'snowball', 'minimums'] as const).map((s) => <div key={s}>{STRAT[s].label} <span className="v">{formatMoney(Math.round(p[s] * 100), { decimals: 0 })}</span></div>)}
                </div>
              );
            }} />
            <Line dataKey="minimums" stroke={STRAT.minimums.color} strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
            <Line dataKey="snowball" stroke={STRAT.snowball.color} strokeWidth={2} dot={false} isAnimationActive={false} />
            <Line dataKey="avalanche" stroke={STRAT.avalanche.color} strokeWidth={2.5} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-legend" style={{ marginTop: 6 }}>
        {(['avalanche', 'snowball', 'minimums'] as const).map((s) => <span key={s}><i style={{ background: STRAT[s].color }} />{STRAT[s].label}</span>)}
      </div>
      <h3 style={{ margin: '18px 0 8px' }}>Payoff order: {STRAT[pick].label.toLowerCase()}</h3>
      <div className="table-wrap">
        <table>
          <tbody>
            {chosen.order.map((o, i) => (
              <tr key={o.id}><td className="mono muted" style={{ width: 32 }}>{i + 1}</td><td>{o.name}</td><td className="r">{formatDate(o.date)}</td><td className="r small muted">month {o.month}</td></tr>
            ))}
            {chosen.stalled && <tr><td colSpan={4} className="gain-neg small">Some debts are never paid off at these payments. Add an extra amount or raise the minimums.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LoanTable({ debts, today, pay }: { debts: AccountRow[]; today: string; pay: Map<string, LoanPayment> }) {
  const [editing, setEditing] = useState(false);
  const missing = debts.filter((d) => !d.creditLimitCents && d.type.key !== 'credit_card' && !d.originalPrincipalCents).length;
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="card-head" style={{ padding: '18px 20px 0' }}>
        <div><h2>All debts</h2><span className="small muted">Payments come from your linked bills on Income &amp; Bills, or what you enter here</span></div>
        <button onClick={() => setEditing(true)}>✏️ Fill in loan details{missing ? ` (${missing} missing)` : ''}</button>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Debt</th><th className="r">Rate</th><th className="r">Balance</th><th style={{ width: '20%' }}>Paid off</th><th className="r">Monthly payment</th><th className="r">Paid off by</th></tr></thead>
          <tbody>
            {debts.map((d) => {
              const paid = d.originalPrincipalCents ? Math.max(0, Math.min(1, 1 - d.balanceCents / d.originalPrincipalCents)) : null;
              const p = pay.get(d.id);
              const rate = effectiveRatePpm(d.ratePpm, d.promoRatePpm, d.promoEndsOn, today);
              const proj = p ? payoffWithPayment(d.balanceCents, rate, p.cents) : null;
              const done = proj?.months != null ? addMonths(today, proj.months) : null;
              const late = done && d.payoffTargetOn && done > d.payoffTargetOn;
              return (
                <tr key={d.id}>
                  <td><div className="name-cell"><AccountGlyph account={d} size={34} /><div><Link to={`/accounts/${d.id}`}>{d.name}</Link><div className="small muted row" style={{ gap: 5 }}>{d.type.label}{d.institution && <> · <InstitutionBadge name={d.institution} size={15} />{d.institution}</>}</div></div></div></td>
                  <td className="r num">{formatRate(rate)}{d.promoEndsOn && d.promoEndsOn >= today && <div className="small muted">promo</div>}</td>
                  <td className="r num">{formatMoney(d.balanceCents)}</td>
                  <td>{paid == null ? (d.creditLimitCents || d.type.key === 'credit_card' ? <span className="small muted">—</span> : <button className="link-btn small" onClick={() => setEditing(true)}>Add original amount</button>) : (
                    <><div className="meter" style={{ marginTop: 0 }}><span style={{ width: `${paid * 100}%`, background: 'var(--good)' }} /></div>
                      <div className="small muted mono" style={{ marginTop: 4 }}>{(paid * 100).toFixed(0)}% of {formatMoney(d.originalPrincipalCents!, { decimals: 0 })}</div></>
                  )}</td>
                  <td className="r">{p ? <><span className="num">{formatMoney(p.cents)}</span><div className="small muted">{p.source === 'bill' ? `${p.billName}${p.sharedWith && p.sharedWith > 1 ? ` · share of ${p.sharedWith}` : ''}` : 'entered'}</div></> : <button className="link-btn small" onClick={() => setEditing(true)}>Add payment</button>}</td>
                  <td className="r">
                    {done ? <b className={`nowrap ${late ? 'gain-neg' : ''}`}>{formatDate(done)}</b> : p && proj?.months == null ? <span className="small gain-neg">Doesn't cover interest</span> : <span className="small muted">—</span>}
                    {d.payoffTargetOn && <div className="small muted nowrap">target {formatDate(d.payoffTargetOn, 'short')} {d.payoffTargetOn.slice(0, 4)}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {editing && <LoanDetailsDialog debts={debts} pay={pay} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** Every loan's original amount and monthly payment in one place, instead of opening each account. */
function LoanDetailsDialog({ debts, pay, onClose }: { debts: AccountRow[]; pay: Map<string, LoanPayment>; onClose: () => void }) {
  const loans = debts.filter((d) => d.type.key !== 'credit_card');
  const [orig, setOrig] = useState<Record<string, number | null>>(Object.fromEntries(loans.map((d) => [d.id, d.originalPrincipalCents])));
  const [min, setMin] = useState<Record<string, number | null>>(Object.fromEntries(loans.map((d) => [d.id, d.minPaymentCents])));
  const toast = useToast();
  const save = useWrite(async () => {
    for (const d of loans) {
      const patch: AccountPatch = {};
      if (orig[d.id] !== d.originalPrincipalCents) patch.originalPrincipalCents = orig[d.id] ?? null;
      if (min[d.id] !== d.minPaymentCents) patch.minPaymentCents = min[d.id] ?? null;
      if (Object.keys(patch).length) await api.updateAccount(d.id, patch);
    }
  });
  return (
    <Dialog open wide title="Loan details" onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => { toast('Loan details saved'); onClose(); } })}>{save.isPending ? 'Saving…' : 'Save all'}</button></>}>
      {save.error && <div className="error-box" style={{ marginBottom: 12 }}>{(save.error as Error).message}</div>}
      <p className="small muted" style={{ marginTop: 0 }}>
        <b>Original amount</b> is what you first borrowed (on your servicer's site, often as "original principal" or "disbursed"). It drives the "paid off" bar.
        <b> Monthly payment</b> is your required payment. Leave it blank when a linked bill already covers the loan; the bill's share is shown in grey.
      </p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Loan</th><th className="r">Balance</th><th style={{ width: 170 }}>Original amount</th><th style={{ width: 170 }}>Monthly payment</th></tr></thead>
          <tbody>
            {loans.map((d) => {
              const p = pay.get(d.id);
              return (
                <tr key={d.id}>
                  <td>{d.name}<div className="small muted">{d.institution}</div></td>
                  <td className="r num">{formatMoney(d.balanceCents)}</td>
                  <td><MoneyInput value={orig[d.id] ?? null} onChange={(v) => setOrig({ ...orig, [d.id]: v })} ariaLabel={`${d.name} original amount`} /></td>
                  <td>
                    <MoneyInput value={min[d.id] ?? null} onChange={(v) => setMin({ ...min, [d.id]: v })} ariaLabel={`${d.name} monthly payment`} />
                    {p?.source === 'bill' && <div className="small muted" style={{ marginTop: 4 }}>{formatMoney(p.cents)} from {p.billName}</div>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}
