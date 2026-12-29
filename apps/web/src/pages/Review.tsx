import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  addMonths, creditCardStatus, formatDate, formatMoney, monthBounds, monthPlan, summarize, todayISO, daysBetween,
} from '@pfa/core';
import { api } from '../lib/api';
import { needsFeeReview } from '../lib/accountKinds';
import { loanPayments } from '../lib/loans';
import { useAccountRows, useCategories, useExpenses, useIncome, useRecurring, useReviews, useWrite } from '../lib/data';
import { QuickUpdate } from './QuickUpdate';
import { ErrorState, Loading } from '../components/States';
import { useToast } from '../components/Toast';

const STEPS = ['Update balances', 'Debts & cards', 'Last month’s spending', 'Wrap up'];

/** The once-a-month routine, in four short steps. */
export function Review() {
  const [step, setStep] = useState(0);
  const month = todayISO().slice(0, 7);
  return (
    <>
      <div className="page-head">
        <div><h1>Monthly review</h1><p>About five minutes, once a month. Statements in hand helps.</p></div>
      </div>
      <div className="row" style={{ marginBottom: 18, gap: 6 }}>
        {STEPS.map((s, i) => (
          <button key={s} className={i === step ? 'primary' : i < step ? '' : 'ghost'} onClick={() => setStep(i)} aria-current={i === step ? 'step' : undefined}>
            <span className="mono" style={{ opacity: 0.7 }}>{i + 1}</span> {s}
          </button>
        ))}
      </div>
      {step === 0 && <QuickUpdate embedded onDone={() => setStep(1)} />}
      {step === 1 && <DebtCheck onNext={() => setStep(2)} />}
      {step === 2 && <SpendingCheck onNext={() => setStep(3)} />}
      {step === 3 && <WrapUp month={month} />}
    </>
  );
}

function DebtCheck({ onNext }: { onNext: () => void }) {
  const { rows } = useAccountRows();
  const bills = useRecurring();
  if (!rows) return <Loading />;
  const pay = loanPayments(rows, bills.data ?? []);
  const today = todayISO();
  const items: { key: string; tone: 'warn' | 'bad' | 'info'; text: ReactNode; to: string }[] = [];
  for (const r of rows) {
    if (needsFeeReview(r, r.type)) items.push({ key: `fee${r.id}`, tone: 'warn', text: <><b>{r.name}</b>: fees haven't been checked yet.</>, to: `/accounts/${r.id}` });
    if (r.promoEndsOn && r.promoEndsOn >= today && daysBetween(today, r.promoEndsOn) <= 90 && r.balanceCents > 0)
      items.push({ key: `promo${r.id}`, tone: 'bad', text: <><b>{r.name}</b>: promo rate ends {formatDate(r.promoEndsOn)} ({daysBetween(today, r.promoEndsOn)} days) with {formatMoney(r.balanceCents)} still on it.</>, to: `/accounts/${r.id}` });
    if (r.creditLimitCents) {
      const c = creditCardStatus({ balanceCents: r.balanceCents, limitCents: r.creditLimitCents, statementDay: r.statementDay, dueDay: r.dueDay, today });
      if (c && c.utilization >= 0.3) items.push({ key: `util${r.id}`, tone: 'warn', text: <><b>{r.name}</b> is {(c.utilization * 100).toFixed(0)}% used. Pay {formatMoney(c.payForUnder30Cents)} before {c.nextStatement ? formatDate(c.nextStatement, 'short') : 'the statement closes'} to get under 30%.</>, to: `/accounts/${r.id}` });
      if (c?.nextDue && c.daysToDue != null && c.daysToDue <= 7) items.push({ key: `due${r.id}`, tone: 'info', text: <><b>{r.name}</b> payment is due {formatDate(c.nextDue, 'short')}.</>, to: `/accounts/${r.id}` });
    }
    if (r.type.class === 'liability' && r.balanceCents > 0 && !r.creditLimitCents && !pay.has(r.id))
      items.push({ key: `min${r.id}`, tone: 'info', text: <><b>{r.name}</b>: no payment linked. Pick it under “Pays down” on the bill you pay it with, so payoff plans are exact.</>, to: '/cash-flow' });
    if (r.type.class === 'liability' && r.balanceCents > 0 && !r.payoffTargetOn)
      items.push({ key: `tgt${r.id}`, tone: 'info', text: <><b>{r.name}</b>: no payoff date set.</>, to: `/accounts/${r.id}` });
  }
  const order = { bad: 0, warn: 1, info: 2 };
  items.sort((a, b) => order[a.tone] - order[b.tone]);
  return (
    <div className="card">
      <div className="card-head"><div><h2>Debts & cards</h2><span className="small muted">Anything that needs a look this month</span></div><button className="primary" onClick={onNext}>Next</button></div>
      {items.length === 0 ? <p className="gain-pos" style={{ margin: 0 }}>All clear. Nothing needs attention.</p> : (
        <table><tbody>
          {items.map((it) => (
            <tr key={it.key}>
              <td style={{ width: 90 }}><span className={`tag ${it.tone === 'bad' ? 'bad' : it.tone === 'warn' ? 'warn' : ''}`}>{it.tone === 'bad' ? 'Urgent' : it.tone === 'warn' ? 'Check' : 'Tip'}</span></td>
              <td>{it.text}</td>
              <td className="r"><Link to={it.to} className="small">Open</Link></td>
            </tr>
          ))}
        </tbody></table>
      )}
    </div>
  );
}

function SpendingCheck({ onNext }: { onNext: () => void }) {
  const lastMonthEnd = monthBounds(addMonths(monthBounds(todayISO()).start, -1)).end;
  const { start, end } = monthBounds(lastMonthEnd);
  const income = useIncome(); const cats = useCategories(); const bills = useRecurring(); const exp = useExpenses(start, end);
  if (!income.data || !cats.data || !bills.data || !exp.data) return <Loading />;
  const p = monthPlan({ incomes: income.data, categories: cats.data, recurring: bills.data, expenses: exp.data, today: lastMonthEnd });
  const over = p.categories.filter((c) => c.overCents > 0).sort((a, b) => b.overCents - a.overCents);
  const spent = exp.data.reduce((t, e) => t + e.amountCents, 0);
  const label = new Date(`${start}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' });
  return (
    <div className="card">
      <div className="card-head"><div><h2>{label} spending</h2><span className="small muted">{exp.data.length} expenses logged, {formatMoney(spent)} total</span></div><button className="primary" onClick={onNext}>Next</button></div>
      {!income.data.length ? <p className="muted" style={{ margin: 0 }}>Set up income and budgets to compare spending with your plan.</p> : (
        <>
          <p style={{ marginTop: 0 }}>
            {p.safeToSpendCents >= 0
              ? <>You finished {label} with <b className="mono gain-pos">{formatMoney(p.safeToSpendCents)}</b> of unplanned money left.</>
              : <>You went <b className="mono gain-neg">{formatMoney(-p.safeToSpendCents)}</b> past your plan in {label}.</>}
          </p>
          {over.length > 0 ? (
            <table><thead><tr><th>Over budget</th><th className="r">Planned</th><th className="r">Spent</th><th className="r">Over</th></tr></thead><tbody>
              {over.map((c) => <tr key={c.id}><td>{c.name}</td><td className="r num">{formatMoney(c.plannedCents)}</td><td className="r num">{formatMoney(c.spentCents)}</td><td className="r num gain-neg">{formatMoney(c.overCents)}</td></tr>)}
            </tbody></table>
          ) : <p className="gain-pos" style={{ margin: 0 }}>No category went over budget.</p>}
          <p className="small muted" style={{ marginBottom: 0 }}>If a category keeps going over, raise its budget on the Budget page so your "left to spend" stays honest.</p>
        </>
      )}
    </div>
  );
}

function WrapUp({ month }: { month: string }) {
  const { rows } = useAccountRows();
  const reviews = useReviews();
  const [notes, setNotes] = useState('');
  const toast = useToast();
  const nav = useNavigate();
  const nw = useMemo(() => (rows ? summarize(rows.map((r) => r.calc), todayISO()).netWorthCents : 0), [rows]);
  const save = useWrite(() => api.createReview({ month, netWorthCents: nw, notes: notes.trim() || null }));
  if (!rows || !reviews.data) return <Loading />;
  if (reviews.error) return <ErrorState error={reviews.error} />;
  const last = [...reviews.data].filter((r) => r.month < month).pop();
  const change = last ? nw - last.netWorthCents : null;
  return (
    <div className="card">
      <div className="card-head"><h2>Wrap up</h2></div>
      <div className="grid grid-halves" style={{ marginBottom: 16 }}>
        <div><div className="small muted">Net worth now</div><div className="mono" style={{ fontSize: 26, fontWeight: 600 }}>{formatMoney(nw)}</div></div>
        <div><div className="small muted">{last ? `Since your ${last.month} review` : 'Since last review'}</div>
          <div className={`mono ${change == null ? '' : change >= 0 ? 'gain-pos' : 'gain-neg'}`} style={{ fontSize: 26, fontWeight: 600 }}>{change == null ? 'First review' : formatMoney(change, { sign: true })}</div></div>
      </div>
      <label className="field">Notes for future you <span className="hint">Optional: what changed, what to do next month</span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
      </label>
      <div className="row" style={{ marginTop: 14, justifyContent: 'flex-end' }}>
        <button className="primary" disabled={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => { toast('Review complete. See you next month'); nav('/'); } })}>Finish review</button>
      </div>
      {reviews.data.length > 0 && (
        <details style={{ marginTop: 16 }}>
          <summary className="small muted" style={{ cursor: 'pointer' }}>Past reviews ({reviews.data.length})</summary>
          <table style={{ marginTop: 8 }}><tbody>
            {[...reviews.data].reverse().map((r) => <tr key={r.id}><td>{r.month}</td><td className="r num">{formatMoney(r.netWorthCents, { decimals: 0 })}</td><td className="small muted">{r.notes}</td></tr>)}
          </tbody></table>
        </details>
      )}
    </div>
  );
}

export function reviewDue(reviews: { month: string }[] | undefined, today = todayISO()): boolean {
  if (!reviews) return false;
  return !reviews.some((r) => r.month === today.slice(0, 7));
}
