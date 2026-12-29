import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  addDays, allocationByCategory, formatDate, formatMoney, formatRate, historyDates, monthsUntil, netWorthSeries, requiredMonthlyPayment,
  summarize, todayISO,
} from '@pfa/core';
import { FeeReview } from '../components/FeeReview';
import type { AccountRow } from '../lib/data';
import { useAccountRows, useCategories, useExpenses, useIncome, useRecurring, useReviews, useSnapshots } from '../lib/data';
import { reviewDue } from './Review';
import { FlowCard } from './Budget';
import { Sparkline } from '../charts/Sparkline';
import { monthEnds, seriesByCategory } from '@pfa/core';
import { monthBounds, monthPlan, addMonths as addM, effectiveRatePpm, payoffWithPayment } from '@pfa/core';
import { loanPayments } from '../lib/loans';
import { relativeAge } from '../lib/format';
import { NetWorthChart } from '../charts/NetWorthChart';
import { AllocationDonut } from '../charts/AllocationDonut';
import { AccountForm } from '../components/AccountForm';
import { Empty, ErrorState, Loading } from '../components/States';
import { Icon } from '../components/Icon';
import { AccountGlyph, Glyph } from '../components/Glyph';

export function Overview() {
  const { rows, types, isLoading, error } = useAccountRows();
  const snaps = useSnapshots();
  const [adding, setAdding] = useState(false);
  const today = todayISO();

  const view = useMemo(() => {
    if (!rows || !snaps.data) return null;
    const calc = rows.map((r) => r.calc);
    const s = summarize(calc, today);
    const series = netWorthSeries(calc, snaps.data, historyDates(snaps.data, today));
    const monthAgo = netWorthSeries(calc, snaps.data, [addDays(today, -30)])[0]!;
    const hasMonthAgo = snaps.data.some((x) => x.asOf <= addDays(today, -30));
    // Month-end trend for the last year, starting at your first balance entry.
    const first = snaps.data[0]?.asOf ?? today;
    const yearAgo = addDays(today, -365);
    const trend = seriesByCategory(rows.map((r) => ({ id: r.id, class: r.type.class, category: r.type.category })), snaps.data, monthEnds(first > yearAgo ? first : yearAgo, today));
    return { s, series, trend, change: hasMonthAgo ? s.netWorthCents - monthAgo.netWorthCents : null, alloc: allocationByCategory(calc) };
  }, [rows, snaps.data, today]);

  if (error || snaps.error) return <ErrorState error={error ?? snaps.error} />;
  if (isLoading || snaps.isLoading || !view || !rows || !types) return <Loading />;

  const { s } = view;
  const stale = rows.filter((r) => s.staleAccountIds.includes(r.id));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p>Everything you own and owe, from the balances you enter.</p>
        </div>
        <div className="row">
          <button onClick={() => setAdding(true)}><Icon name="plus" /> Add account</button>
          <Link className="btn primary" to="/accounts/update"><Icon name="refresh" /> Update balances</Link>
        </div>
      </div>

      {rows.length === 0 ? (
        <Empty title="Start with your accounts" action={<div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}><Link className="btn primary" to="/setup"><Icon name="plus" /> Quick setup: add them all at once</Link><button onClick={() => setAdding(true)}>Add one account</button></div>}>
          Add checking, savings, retirement and loan accounts with today's balances. Your net worth and charts build from there.
        </Empty>
      ) : (
        <div className="stack">
          <FeeReview rows={rows} />
          <ReviewReminder />
          <div className="card hero hero-nw">
            <div>
              <div className="label">💰 Net worth</div>
              <div className="big">{formatMoney(s.netWorthCents)}</div>
              <div className="delta">
                {view.change === null ? 'Change over 30 days appears once you have a month of history' : `${formatMoney(view.change, { sign: true })} in the last 30 days`}
              </div>
            </div>
            <div className="hero-spark" style={{ gridColumn: '1 / -1', order: 3 }}>
              <Sparkline values={view.trend.map((p) => p.netWorth)} color="#9cc0ff" label="Net worth trend" />
            </div>
            <div className={`hero-split ${s.investedInCents > 0 ? 'three' : ''}`}>
              <div><b>{formatMoney(s.totalAssetsCents, { decimals: 0 })}</b><span>Assets</span></div>
              <div><b>{formatMoney(s.totalDebtCents, { decimals: 0 })}</b><span>Debt</span></div>
              {s.investedInCents > 0 && (
                <div><b>{formatMoney(s.investmentGainCents, { decimals: 0, sign: true })}</b><span>Investment gain</span></div>
              )}
            </div>
          </div>

          <ThisMonth />

          <div className="grid grid-kpi">
            <Kpi emoji="💵" label="Cash" dot="var(--s-cash)" value={s.cashCents} sub="Checking, savings, CDs" spark={view.trend.map((p) => p.cash)} />
            <Kpi emoji="📈" label="Investments" dot="var(--s-investment)" value={s.investmentsCents} sub="Taxable brokerage" spark={view.trend.map((p) => p.investment)} />
            <Kpi emoji="🏖️" label="Retirement" dot="var(--s-retirement)" value={s.retirementCents} sub="401(k), IRA, HSA" spark={view.trend.map((p) => p.retirement)} />
            <Kpi emoji="🧾" label="Total debt" dot="var(--s-debt)" value={s.totalDebtCents} spark={view.trend.map((p) => p.debt)}
              sub={[
                s.debtDailyInterest > 0 ? `Adds ${formatMoney(Math.round(s.debtDailyInterest))}/day in interest` : 'No interest-bearing debt',
                s.creditUtilization != null ? `cards ${(s.creditUtilization * 100).toFixed(0)}% used` : '',
              ].filter(Boolean).join(' · ')} />
          </div>
          <div className="grid grid-kpi three">
            <Kpi emoji="🌱" label="Monthly contributions" value={s.monthlyContributionsCents}
              sub={s.monthlyEmployerCents ? `Includes ${formatMoney(s.monthlyEmployerCents)} from employer` : 'Average per month'} />
            <Kpi emoji="🪙" label="Interest from savings" value={s.guaranteedAnnualInterestCents} sub="Per year at today's APYs" />
            <Kpi emoji="🚀" label="Expected investment growth" value={s.expectedAnnualGrowthCents} sub="Per year at your assumed returns" est />
          </div>

          <div className="grid grid-2">
            <NetWorthChart points={view.series} />
            <AllocationDonut data={view.alloc} />
          </div>

          <FlowCard compact />

          <DebtPlan rows={rows.filter((r) => r.type.class === 'liability' && r.balanceCents > 0)} />

          {stale.length > 0 && (
            <div className="card">
              <div className="card-head">
                <div>
                  <h2>Due for an update</h2>
                  <span className="small muted">Not updated in over a month</span>
                </div>
                <Link className="btn" to="/accounts/update">Update all</Link>
              </div>
              <div className="table-wrap">
                <table>
                  <tbody>
                    {stale.map((r) => {
                      const age = relativeAge(r.balanceAsOf);
                      return (
                        <tr key={r.id}>
                          <td><Link to={`/accounts/${r.id}`} className="name-cell"><AccountGlyph account={r} size={30} />{r.name}</Link></td>
                          <td className="muted">{r.type.label}</td>
                          <td className="r num">{formatMoney(r.balanceCents)}</td>
                          <td className="r"><span className={`tag ${age.tone}`}>{age.text}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          <p className="small muted" style={{ margin: 0 }}>
            Expected growth uses the returns you assumed for each investment account. It is an estimate, not a guarantee. Savings interest uses each account's stated APY, which banks can change.
          </p>
        </div>
      )}
      {adding && <AccountForm open onClose={() => setAdding(false)} types={types} />}
    </>
  );
}

function Kpi({ emoji, label, value, sub, dot, est, spark }: { emoji?: string; label: string; value: number; sub: string; dot?: string; est?: boolean; spark?: number[] }) {
  return (
    <div className="card kpi">
      {spark && spark.length > 1 && <div style={{ order: 9 }}><Sparkline values={spark} color={dot} label={`${label} trend`} /></div>}
      <div className="k-label">
        {emoji ? <Glyph icon={emoji} tint={dot ?? 'var(--accent)'} size={30} /> : dot && <span className="dot" style={{ background: dot }} />}
        {label}
        {est && <span className="tag est">Estimate</span>}
      </div>
      <div className="k-value">{formatMoney(value, { decimals: 0 })}</div>
      <div className="k-sub">{sub}</div>
    </div>
  );
}

/** Every debt: what you pay now and when that finishes it, next to what your target date needs. */
function DebtPlan({ rows }: { rows: AccountRow[] }) {
  const bills = useRecurring();
  const { rows: all } = useAccountRows();
  if (!rows.length) return null;
  const today = todayISO();
  const pay = loanPayments(all ?? rows, bills.data ?? []);
  const plans = rows.map((r) => {
    const p = pay.get(r.id);
    const rate = effectiveRatePpm(r.ratePpm, r.promoRatePpm, r.promoEndsOn, today);
    const proj = p ? payoffWithPayment(r.balanceCents, rate, p.cents) : null;
    const done = proj?.months != null ? addM(today, proj.months) : null;
    if (!r.payoffTargetOn) return { r, p, done, plan: null };
    const months = monthsUntil(today, r.payoffTargetOn);
    const promoMonths = r.promoEndsOn && r.promoRatePpm != null ? Math.min(months, monthsUntil(today, r.promoEndsOn)) : 0;
    return { r, p, done, plan: requiredMonthlyPayment({ balanceCents: r.balanceCents, aprPpm: r.ratePpm ?? 0, months, promoPpm: r.promoRatePpm, promoMonths }) };
  }).sort((a, b) => (a.done ?? a.r.payoffTargetOn ?? '9999').localeCompare(b.done ?? b.r.payoffTargetOn ?? '9999'));
  const paying = plans.reduce((t, x) => t + (x.p?.cents ?? 0), 0);
  const needed = plans.reduce((t, x) => t + (x.plan?.paymentCents ?? 0), 0);
  const lastDone = plans.filter((x) => x.done).map((x) => x.done!).sort().pop() ?? null;
  const noPay = plans.filter((x) => !x.p && x.r.balanceCents > 0).length;
  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="card-head" style={{ padding: '18px 20px 0' }}>
        <div>
          <h2>Debt payoff plan</h2>
          <span className="small muted">{lastDone ? `Paid off around ${formatDate(lastDone)} at what you pay now${noPay ? ` · ${noPay} without a payment` : ''}` : 'Link your payment bills (Income & Bills → Pays down) to see when each one is done'}</span>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="small muted">You pay each month</div>
          <div className="mono" style={{ fontSize: 20, fontWeight: 600 }}>{formatMoney(paying)}</div>
          {needed > 0 && <div className="small muted">{formatMoney(needed)} needed for your target dates</div>}
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Debt</th><th className="r">Rate</th><th className="r">Balance</th><th className="r">You pay</th><th className="r">Paid off</th><th className="r hide-sm">For target</th></tr></thead>
          <tbody>
            {plans.map(({ r, p, done, plan }) => (
              <tr key={r.id}>
                <td><Link to={`/accounts/${r.id}`} className="name-cell" style={{ display: 'inline-flex' }}><AccountGlyph account={r} size={30} />{r.name}</Link>{r.promoEndsOn && r.promoEndsOn >= today && <span className="tag good" style={{ marginLeft: 8 }}>{formatRate(r.promoRatePpm, 0)} until {formatDate(r.promoEndsOn, 'short')}</span>}</td>
                <td className="r num">{formatRate(r.ratePpm)}</td>
                <td className="r num">{formatMoney(r.balanceCents)}</td>
                <td className="r num">{p ? formatMoney(p.cents) : <span className="small muted">—</span>}</td>
                <td className="r">{done ? <span className={r.payoffTargetOn && done > r.payoffTargetOn ? 'gain-neg' : ''}>{formatDate(done)}</span> : <span className="small muted">—</span>}</td>
                <td className="r hide-sm">{plan ? <><span className="num">{formatMoney(plan.paymentCents)}</span><div className="small muted">by {formatDate(r.payoffTargetOn!, 'short')} {r.payoffTargetOn!.slice(0, 4)}</div></> : <Link to={`/accounts/${r.id}`} className="small">Set date</Link>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The budget's headline number, when income has been set up. */
function ThisMonth() {
  const today = todayISO();
  const { start, end } = monthBounds(today);
  const income = useIncome();
  const cats = useCategories();
  const bills = useRecurring();
  const exp = useExpenses(start, end);
  if (!income.data || !cats.data || !bills.data || !exp.data) return null;
  if (!income.data.length) {
    return (
      <div className="banner info">
        <b>Know what you can actually spend.</b><span>Add your take-home pay and bills to get a monthly "left to spend" number.</span>
        <span className="spacer" /><Link className="btn" to="/cash-flow">Set up income</Link>
      </div>
    );
  }
  const p = monthPlan({ incomes: income.data, categories: cats.data, recurring: bills.data, expenses: exp.data, today });
  return (
    <Link to="/budget" className="card" style={{ display: 'flex', alignItems: 'center', gap: 24, flexWrap: 'wrap', color: 'inherit', textDecoration: 'none' }}>
      <div>
        <div className="small muted">Left to spend this month</div>
        <div className={`mono ${p.safeToSpendCents < 0 ? 'gain-neg' : ''}`} style={{ fontSize: 28, fontWeight: 600 }}>{formatMoney(p.safeToSpendCents)}</div>
      </div>
      <div className="small" style={{ color: 'var(--ink-2)' }}>
        {p.safeToSpendCents > 0 ? <>About <b className="mono">{formatMoney(p.weeklyAllowanceCents, { decimals: 0 })}</b> a week for the {p.daysLeftInMonth} days left</> : 'Past your plan for this month'}
        <div className="muted">Take-home {formatMoney(p.incomeCents, { decimals: 0 })} − planned {formatMoney(p.plannedTotalCents, { decimals: 0 })} − already used {formatMoney(p.unplannedSpentCents + p.overspendCents, { decimals: 0 })}</div>
      </div>
      <span className="spacer" />
      <span className="btn">Open budget</span>
    </Link>
  );
}

function ReviewReminder() {
  const reviews = useReviews();
  if (!reviewDue(reviews.data)) return null;
  const month = new Date().toLocaleDateString('en-US', { month: 'long' });
  return (
    <div className="banner info">
      <b>Your {month} review is ready.</b><span>Update balances, check cards and debts, and see how last month went. About five minutes.</span>
      <span className="spacer" /><Link className="btn primary" to="/review">Start review</Link>
    </div>
  );
}
