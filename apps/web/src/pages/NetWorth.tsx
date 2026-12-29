import { useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  BUDGET_GROUP_LABEL, addMonths, formatDate, formatMoney, monthBounds, monthEnds, monthPlan, projectCashFlow, seriesByCategory, summarize,
  toMonthly, todayISO, type BudgetGroup,
} from '@pfa/core';
import { useAccountRows, useCategories, useExpenses, useIncome, useRecurring, useSnapshots } from '../lib/data';
import { ErrorState, Loading } from '../components/States';

type Range = '3M' | '6M' | '1Y' | 'YTD' | 'All' | 'Custom';
type Grain = 'month' | 'quarter' | 'year';
const SERIES = { nw: 'var(--accent)', assets: 'var(--s-retirement)', debt: 'var(--s-debt)' };
const PIE = ['var(--s-cash)', 'var(--s-investment)', 'var(--s-retirement)', 'var(--s-other)', '#ee7fac', '#6a4ce2', 'var(--s-debt)', '#008a17'];
const axis = { tick: { fill: 'var(--ink-3)', fontSize: 12 }, axisLine: false, tickLine: false } as const;
const money = (v: number) => formatMoney(v * 100, { compact: true });
const monthLabel = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', year: '2-digit' });

export function NetWorth() {
  const today = todayISO();
  const [tab, setTab] = useState<'worth' | 'flow'>('worth');
  const [range, setRange] = useState<Range>('1Y');
  const [from, setFrom] = useState(addMonths(today, -12));
  const [to, setTo] = useState(today);
  const [grain, setGrain] = useState<Grain>('month');
  const { rows, isLoading, error } = useAccountRows();
  const snaps = useSnapshots();

  const start = useMemo(() => {
    if (range === 'Custom') return from;
    if (range === 'YTD') return `${today.slice(0, 4)}-01-01`;
    if (range === 'All') return snaps.data?.[0]?.asOf ?? addMonths(today, -12);
    return addMonths(today, range === '3M' ? -3 : range === '6M' ? -6 : -12);
  }, [range, from, today, snaps.data]);
  const end = range === 'Custom' ? to : today;

  if (error || snaps.error) return <ErrorState error={error ?? snaps.error} />;
  if (isLoading || !rows || !snaps.data) return <Loading />;

  return (
    <>
      <div className="page-head">
        <div><h1>Net Worth & Reports</h1><p>How your money has moved over time, and where it's heading.</p></div>
        <div className="seg" role="tablist">
          <button className={tab === 'worth' ? 'on' : ''} onClick={() => setTab('worth')} aria-pressed={tab === 'worth'}>Net worth</button>
          <button className={tab === 'flow' ? 'on' : ''} onClick={() => setTab('flow')} aria-pressed={tab === 'flow'}>Cash flow & spending</button>
        </div>
      </div>
      <div className="row" style={{ marginBottom: 16 }}>
        <div className="seg" role="group" aria-label="Date range">
          {(['3M', '6M', '1Y', 'YTD', 'All', 'Custom'] as Range[]).map((r) => <button key={r} className={range === r ? 'on' : ''} onClick={() => setRange(r)} aria-pressed={range === r}>{r}</button>)}
        </div>
        {range === 'Custom' && (
          <>
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} style={{ width: 160 }} aria-label="From" />
            <span className="muted">to</span>
            <input type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} style={{ width: 160 }} aria-label="To" />
          </>
        )}
        {tab === 'flow' && (
          <div className="seg" role="group" aria-label="Group by" style={{ marginLeft: 'auto' }}>
            {(['month', 'quarter', 'year'] as Grain[]).map((g) => <button key={g} className={grain === g ? 'on' : ''} onClick={() => setGrain(g)} aria-pressed={grain === g}>{g === 'month' ? 'Monthly' : g === 'quarter' ? 'Quarterly' : 'Annually'}</button>)}
          </div>
        )}
      </div>
      {tab === 'worth' ? <WorthTab rows={rows} snaps={snaps.data} start={start} end={end} /> : <FlowTab start={start} end={end} grain={grain} />}
    </>
  );
}

// ------------------------------------------------------------------ Net worth

function WorthTab({ rows, snaps, start, end }: { rows: NonNullable<ReturnType<typeof useAccountRows>['rows']>; snaps: NonNullable<ReturnType<typeof useSnapshots>['data']>; start: string; end: string }) {
  const today = todayISO();
  const accts = rows.map((r) => ({ id: r.id, class: r.type.class, category: r.type.category }));
  const s = summarize(rows.map((r) => r.calc), today);
  // Start at your first balance entry; months before it would just be $0.
  const first = snaps[0]?.asOf ?? today;
  const from = first > start ? first : start;
  const points = useMemo(() => seriesByCategory(accts, snaps, monthEnds(from, end)), [JSON.stringify(accts), snaps, from, end]); // eslint-disable-line react-hooks/exhaustive-deps
  const [lastMonth, yearAgo] = seriesByCategory(accts, snaps, [monthBounds(addMonths(today, -1)).end, addMonths(today, -12)]);
  const hasOld = (d: string) => snaps.some((x) => x.asOf <= d);
  const mChange = hasOld(lastMonth!.date) ? s.netWorthCents - lastMonth!.netWorth : null;
  const yChange = hasOld(yearAgo!.date) ? s.netWorthCents - yearAgo!.netWorth : null;
  const data = points.map((p) => ({ ...p, nwV: p.netWorth / 100, aV: p.assets / 100, dV: p.debt / 100, inV: p.investedIn / 100, valV: p.investedValue / 100 }));
  const table = points.map((p, i) => ({ p, prev: i > 0 ? points[i - 1]! : null })).reverse();

  return (
    <div className="stack">
      <div className="grid grid-kpi">
        <Kpi label="Net worth" value={s.netWorthCents} sub={`${formatMoney(s.totalAssetsCents, { decimals: 0 })} assets − ${formatMoney(s.totalDebtCents, { decimals: 0 })} debt`} />
        <Kpi label="Since last month" value={mChange} signed sub={mChange == null ? 'Needs a month of history' : `vs ${formatDate(lastMonth!.date)}`} />
        <Kpi label="Past 12 months" value={yChange} signed sub={yChange == null ? 'Needs a year of history' : `vs ${formatDate(yearAgo!.date)}`} />
        <Kpi label="Debt-to-asset ratio" text={s.debtToAssetRatio == null ? '—' : `${(s.debtToAssetRatio * 100).toFixed(0)}%`} sub="Debt ÷ assets. Lower is stronger" />
        <Kpi label="Liquid assets" value={s.liquidCents} sub="Cash you can reach quickly" />
        <Kpi label="Invested assets" value={s.investmentsCents + s.retirementCents} sub="Brokerage + retirement" />
        <Kpi label="Total liabilities" value={s.totalDebtCents} sub={`${formatMoney(Math.round(s.debtDailyInterest))}/day in interest`} />
        <SavingsRateKpi />
      </div>

      <div className="card">
        <div className="card-head">
          <div><h2>Net worth, assets and debt</h2><span className="small muted">Month-end values from your balance history</span></div>
          <Legend items={[['Net worth', SERIES.nw], ['Assets', SERIES.assets], ['Debt', SERIES.debt]]} />
        </div>
        <div className="chart" style={{ height: 300 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="date" tickFormatter={(d) => monthLabel(String(d).slice(0, 7))} {...axis} minTickGap={30} />
              <YAxis tickFormatter={money} {...axis} width={64} />
              <Tooltip content={({ active, payload }) => {
                const p = active && (payload?.[0]?.payload as (typeof data)[number] | undefined);
                if (!p) return null;
                return <div className="chart-tip"><div className="t">{formatDate(p.date)}</div>
                  <div>Net worth <span className="v">{formatMoney(p.netWorth)}</span></div>
                  <div className="muted">Assets <span className="mono">{formatMoney(p.assets)}</span></div>
                  <div className="muted">Debt <span className="mono">{formatMoney(p.debt)}</span></div></div>;
              }} />
              <ReferenceLine y={0} stroke="var(--ink-3)" />
              <Line dataKey="aV" stroke={SERIES.assets} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="dV" stroke={SERIES.debt} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line dataKey="nwV" stroke={SERIES.nw} strokeWidth={3} dot={{ r: 3 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-halves">
        <div className="card">
          <div className="card-head"><div><h2>Debt reduction</h2><span className="small muted">Total owed at each month end</span></div></div>
          <div className="chart chart-sm">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="date" tickFormatter={(d) => monthLabel(String(d).slice(0, 7))} {...axis} minTickGap={20} />
                <YAxis tickFormatter={money} {...axis} width={60} />
                <Tooltip cursor={{ fill: 'var(--panel-2)' }} content={({ active, payload }) => {
                  const p = active && (payload?.[0]?.payload as (typeof data)[number] | undefined);
                  return p ? <div className="chart-tip"><div className="t">{formatDate(p.date)}</div><span className="v">{formatMoney(p.debt)}</span></div> : null;
                }} />
                <Bar dataKey="dV" fill={SERIES.debt} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <div><h2>Investment growth</h2><span className="small muted">Value vs money put in (accounts with contribution figures)</span></div>
            <Legend items={[['Value', 'var(--s-retirement)'], ['Put in', 'var(--ink-3)']]} />
          </div>
          {data.filter((d) => d.investedIn > 0).length >= 2 ? (
            <div className="chart chart-sm">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.filter((d) => d.investedIn > 0)} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis dataKey="date" tickFormatter={(d) => monthLabel(String(d).slice(0, 7))} {...axis} minTickGap={20} />
                  <YAxis tickFormatter={money} {...axis} width={60} domain={['auto', 'auto']} />
                  <Tooltip content={({ active, payload }) => {
                    const p = active && (payload?.[0]?.payload as (typeof data)[number] | undefined);
                    if (!p) return null;
                    const g = p.investedValue - p.investedIn;
                    return <div className="chart-tip"><div className="t">{formatDate(p.date)}</div><div>Value <span className="v">{formatMoney(p.investedValue)}</span></div>
                      <div className="muted">Put in <span className="mono">{formatMoney(p.investedIn)}</span></div><div className={g >= 0 ? 'gain-pos' : 'gain-neg'}>Gain <span className="mono">{formatMoney(g, { sign: true })}</span></div></div>;
                  }} />
                  <Line dataKey="valV" stroke="var(--s-retirement)" strokeWidth={2.5} dot={false} isAnimationActive={false} connectNulls />
                  <Line dataKey="inV" stroke="var(--ink-3)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <div className="empty small">Growth charts once you have two or more months of "money put in" figures on your investment and retirement accounts (enter them with Update balance).</div>}
        </div>
      </div>

      <div className="card" style={{ padding: 0 }}>
        <div className="card-head" style={{ padding: '18px 20px 0' }}><h2>Month by month</h2></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Month end</th><th className="r">Assets</th><th className="r">Debt</th><th className="r">Net worth</th><th className="r">Change</th><th className="r">%</th></tr></thead>
            <tbody>
              {table.map(({ p, prev }) => {
                const ch = prev ? p.netWorth - prev.netWorth : null;
                return (
                  <tr key={p.date}>
                    <td>{formatDate(p.date)}</td>
                    <td className="r num">{formatMoney(p.assets, { decimals: 0 })}</td>
                    <td className="r num">{formatMoney(p.debt, { decimals: 0 })}</td>
                    <td className="r num"><b>{formatMoney(p.netWorth, { decimals: 0 })}</b></td>
                    <td className={`r num ${ch == null ? '' : ch >= 0 ? 'gain-pos' : 'gain-neg'}`}>{ch == null ? '—' : formatMoney(ch, { decimals: 0, sign: true })}</td>
                    <td className="r num muted">{ch == null || !prev?.netWorth ? '—' : `${((ch / Math.abs(prev.netWorth)) * 100).toFixed(1)}%`}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function SavingsRateKpi() {
  const today = todayISO();
  const { start, end } = monthBounds(today);
  const income = useIncome(); const cats = useCategories(); const bills = useRecurring(); const exp = useExpenses(start, end);
  if (!income.data || !cats.data || !bills.data || !exp.data) return <Kpi label="Savings rate" text="…" sub="" />;
  if (!income.data.length) return <Kpi label="Savings rate" text="—" sub="Add income on Income & Bills" />;
  const p = monthPlan({ incomes: income.data, categories: cats.data, recurring: bills.data, expenses: exp.data, today });
  const rate = p.incomeCents ? (p.byGroup.savings + p.byGroup.investing) / p.incomeCents : 0;
  return <Kpi label="Savings rate" text={`${(rate * 100).toFixed(0)}%`} sub="Planned savings + investing ÷ take-home" />;
}

// ------------------------------------------------------------------ Cash flow

function FlowTab({ start, end, grain }: { start: string; end: string; grain: Grain }) {
  const today = todayISO();
  const income = useIncome(); const cats = useCategories(); const bills = useRecurring();
  const exp = useExpenses(monthBounds(start).start, end);
  const [includeBills, setIncludeBills] = useState(true);
  const err = income.error ?? cats.error ?? bills.error ?? exp.error;
  if (err) return <ErrorState error={err} />;
  if (!income.data || !cats.data || !bills.data || !exp.data) return <Loading />;

  const groupOf = new Map(cats.data.map((c) => [c.id, c.group]));
  const nameOf = new Map(cats.data.map((c) => [c.id, c.name]));
  const monthlyIncome = income.data.reduce((t, i) => t + toMonthly(i.amountCents, i.frequency), 0);
  const billsByGroup = { fixed: 0, variable: 0, debt: 0, savings: 0, investing: 0 } as Record<BudgetGroup, number>;
  for (const b of bills.data) billsByGroup[groupOf.get(b.categoryId) ?? 'fixed'] += toMonthly(b.amountCents, b.frequency);
  const billSpend = billsByGroup.fixed + billsByGroup.variable + billsByGroup.debt;

  // Periods
  const key = (d: string) => grain === 'month' ? d.slice(0, 7) : grain === 'year' ? d.slice(0, 4) : `${d.slice(0, 4)} Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
  // Don't invent history: periods start when you began tracking income, bills or expenses.
  const firstData = [...income.data.map((i) => i.createdAt.slice(0, 10)), ...exp.data.map((e) => e.occurredOn)].sort()[0] ?? today;
  const flowStart = firstData > start ? firstData : start;
  const months = monthEnds(flowStart, end).map((d) => d.slice(0, 7));
  const periods = new Map<string, { income: number; logged: number; bills: number; months: number }>();
  for (const m of months) {
    const k = key(`${m}-01`);
    const p = periods.get(k) ?? { income: 0, logged: 0, bills: 0, months: 0 };
    p.income += monthlyIncome; p.bills += billSpend; p.months++;
    periods.set(k, p);
  }
  for (const e of exp.data) { const p = periods.get(key(e.occurredOn)); if (p) p.logged += e.amountCents; }
  const flow = [...periods.entries()].map(([k, p]) => {
    const spending = p.logged + (includeBills ? p.bills : 0);
    return { k, income: p.income / 100, spending: spending / 100, kept: (p.income - spending) / 100, rate: p.income ? (p.income - spending) / p.income : 0 };
  });

  // Spending by category in range
  const byCat = new Map<string, number>();
  for (const e of exp.data) {
    if (e.occurredOn < start || e.occurredOn > end) continue;
    const name = e.categoryId ? nameOf.get(e.categoryId) ?? 'Other' : 'Uncategorized';
    byCat.set(name, (byCat.get(name) ?? 0) + e.amountCents);
  }
  if (includeBills) {
    const n = months.length;
    for (const b of bills.data) {
      const g = groupOf.get(b.categoryId);
      if (g === 'savings' || g === 'investing') continue;
      const name = nameOf.get(b.categoryId) ?? 'Bills';
      byCat.set(name, (byCat.get(name) ?? 0) + toMonthly(b.amountCents, b.frequency) * n);
    }
  }
  const sorted = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
  const pie = [...sorted.slice(0, 7), ...(sorted.length > 7 ? [['Everything else', sorted.slice(7).reduce((t, [, v]) => t + v, 0)] as [string, number]] : [])]
    .map(([name, cents]) => ({ name, cents }));
  const pieTotal = pie.reduce((t, x) => t + x.cents, 0);

  const projection = projectCashFlow({ incomes: income.data, recurring: bills.data, categories: cats.data, today, months: 12 });

  if (!income.data.length) {
    return <div className="card empty"><h2>Add your income first</h2><p>Reports compare your take-home pay with bills and logged spending. Add income on the Income & Bills page.</p></div>;
  }
  const label = (k: string) => (grain === 'month' ? monthLabel(k) : k);

  return (
    <div className="stack">
      <label className="row small" style={{ gap: 8, color: 'var(--ink-2)' }}>
        <input type="checkbox" checked={includeBills} onChange={(e) => setIncludeBills(e.target.checked)} style={{ width: 18, minHeight: 18 }} />
        Count recurring bills as spending (rent, utilities, loan payments) in addition to logged expenses
      </label>
      <div className="grid grid-2">
        <div className="card">
          <div className="card-head">
            <div><h2>Income vs spending</h2><span className="small muted">Take-home income (planned) vs {includeBills ? 'bills + logged expenses' : 'logged expenses'}, since {formatDate(flowStart)}</span></div>
            <Legend bars items={[['Income', 'var(--s-retirement)'], ['Spending', 'var(--s-debt)']]} />
          </div>
          <div className="chart" style={{ height: 260 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={flow} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="k" tickFormatter={label} {...axis} minTickGap={10} />
                <YAxis tickFormatter={money} {...axis} width={60} />
                <Tooltip cursor={{ fill: 'var(--panel-2)' }} content={({ active, payload }) => {
                  const p = active && (payload?.[0]?.payload as (typeof flow)[number] | undefined);
                  return p ? <div className="chart-tip"><div className="t">{label(p.k)}</div><div>Income <span className="v">{money(p.income)}</span></div><div>Spending <span className="v">{money(p.spending)}</span></div>
                    <div className={p.kept >= 0 ? 'gain-pos' : 'gain-neg'}>Kept <span className="mono">{formatMoney(Math.round(p.kept * 100), { decimals: 0, sign: true })}</span></div></div> : null;
                }} />
                <Bar dataKey="income" fill="var(--s-retirement)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
                <Bar dataKey="spending" fill="var(--s-debt)" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <div className="card-head"><div><h2>Spending by category</h2><span className="small muted">{formatDate(start)} – {formatDate(end)}</span></div></div>
          {pieTotal === 0 ? <div className="empty small">No spending in this range yet.</div> : (
            <div className="stack" style={{ gap: 16 }}>
              <div style={{ height: 170, width: 170, margin: '0 auto' }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={pie} dataKey="cents" nameKey="name" innerRadius="60%" outerRadius="100%" paddingAngle={pie.length > 1 ? 2 : 0} stroke="var(--panel)" strokeWidth={2} isAnimationActive={false}>
                      {pie.map((_, i) => <Cell key={i} fill={PIE[i % PIE.length]} />)}
                    </Pie>
                    <Tooltip content={({ active, payload }) => {
                      const p = active && (payload?.[0]?.payload as { name: string; cents: number } | undefined);
                      return p ? <div className="chart-tip"><div className="t">{p.name}</div><span className="v">{formatMoney(p.cents)}</span> <span className="muted">· {((p.cents / pieTotal) * 100).toFixed(1)}%</span></div> : null;
                    }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="legend-list">
                {pie.map((x, i) => (
                  <div className="li" key={x.name}><span className="dot" style={{ background: PIE[i % PIE.length] }} /><span>{x.name}</span><span className="num">{formatMoney(x.cents, { decimals: 0 })}</span><span className="pct">{((x.cents / pieTotal) * 100).toFixed(0)}%</span></div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-head"><div><h2>Kept each period</h2><span className="small muted">Share of income left after spending (income − spending) ÷ income</span></div></div>
          <div className="chart chart-sm">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={flow} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="k" tickFormatter={label} {...axis} minTickGap={10} />
                <YAxis tickFormatter={(v) => `${Math.round(v * 100)}%`} {...axis} width={48} />
                <ReferenceLine y={0} stroke="var(--ink-3)" />
                <Tooltip cursor={{ fill: 'var(--panel-2)' }} content={({ active, payload }) => {
                  const p = active && (payload?.[0]?.payload as (typeof flow)[number] | undefined);
                  return p ? <div className="chart-tip"><div className="t">{label(p.k)}</div><span className="v">{(p.rate * 100).toFixed(1)}%</span></div> : null;
                }} />
                <Bar dataKey="rate" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false}>
                  {flow.map((f) => <Cell key={f.k} fill={f.rate >= 0 ? 'var(--good)' : 'var(--bad)'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="card">
          <div className="card-head">
            <div><h2>Next 12 months</h2><span className="small muted">Planned income vs planned outflows, counting actual paydays</span></div>
            <Legend bars items={[['Income', 'var(--s-retirement)'], ['Planned out', 'var(--s-cash)']]} />
          </div>
          <div className="chart chart-sm">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projection.map((m) => ({ ...m, inc: m.incomeCents / 100, out: m.outflowCents / 100 }))} margin={{ top: 8, right: 8, bottom: 0, left: 8 }} barGap={2}>
                <CartesianGrid vertical={false} stroke="var(--line)" />
                <XAxis dataKey="month" tickFormatter={monthLabel} {...axis} minTickGap={10} />
                <YAxis tickFormatter={money} {...axis} width={60} />
                <Tooltip cursor={{ fill: 'var(--panel-2)' }} content={({ active, payload }) => {
                  const p = active && (payload?.[0]?.payload as (typeof projection)[number] | undefined);
                  return p ? <div className="chart-tip"><div className="t">{monthLabel(p.month)}{p.paychecks ? ` · ${p.paychecks} paychecks` : ''}</div>
                    <div>Income <span className="v">{formatMoney(p.incomeCents, { decimals: 0 })}</span></div><div>Planned out <span className="v">{formatMoney(p.outflowCents, { decimals: 0 })}</span></div>
                    <div className={p.leftCents >= 0 ? 'gain-pos' : 'gain-neg'}>Left <span className="mono">{formatMoney(p.leftCents, { decimals: 0, sign: true })}</span></div></div> : null;
                }} />
                <Bar dataKey="inc" fill="var(--s-retirement)" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
                <Bar dataKey="out" fill="var(--s-cash)" radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          {projection.some((m) => (m.paychecks ?? 0) >= 3) && (
            <p className="small muted" style={{ marginBottom: 0 }}>
              Three-paycheck months: {projection.filter((m) => (m.paychecks ?? 0) >= 3).map((m) => monthLabel(m.month)).join(', ')}. A good time to put the extra check toward debt or savings.
            </p>
          )}
        </div>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Income is your planned take-home pay; this app doesn't import actual deposits. Bills are assumed paid as scheduled. {BUDGET_GROUP_LABEL.savings} and {BUDGET_GROUP_LABEL.investing.toLowerCase()} aren't counted as spending.</p>
    </div>
  );
}

function Kpi({ label, value, text, sub, signed }: { label: string; value?: number | null; text?: string; sub: string; signed?: boolean }) {
  const v = text ?? (value == null ? '—' : formatMoney(value, { decimals: 0, sign: signed }));
  const tone = signed && value != null ? (value >= 0 ? 'gain-pos' : 'gain-neg') : '';
  return <div className="card kpi"><div className="k-label">{label}</div><div className={`k-value ${tone}`}>{v}</div><div className="k-sub">{sub}</div></div>;
}

function Legend({ items, bars }: { items: [string, string][]; bars?: boolean }) {
  return <div className="chart-legend">{items.map(([l, c]) => <span key={l}><i style={{ background: c, height: bars ? 8 : undefined, borderRadius: bars ? 2 : undefined }} />{l}</span>)}</div>;
}
