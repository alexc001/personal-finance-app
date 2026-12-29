import { useMemo, useState, type ReactNode } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { SETUP_SKIP_KEY } from './Setup';
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  CATEGORY_LABEL, defaultAccountIcon, defaultCategoryIcon, formatDate, formatMoney, monthBounds, monthEnds, seriesByCategory, summarize, toMonthly, todayISO, type AccountCategory,
} from '@pfa/core';
import { Waterfall, type WaterfallStep } from '../charts/Waterfall';
import { useAccountRows, useCategories, useExpenses, useIncome, useRecurring, useSnapshots } from '../lib/data';
import { CATEGORY_COLOR } from '../lib/format';
import { Icon } from '../components/Icon';
import { ErrorState, Loading } from '../components/States';
import { PaycheckPrompt } from '../components/Paychecks';
import { CustomizeDashboard, MetricStrip, PinnedAccounts } from '../components/DashHeader';

const axis = { tick: { fill: 'var(--ink-3)', fontSize: 13 }, axisLine: false, tickLine: false } as const;
const short = (v: number) => formatMoney(v * 100, { compact: true });
const ym = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short' });
const ASSET_ICON: Record<string, string> = { cash: '💵', investment: '📈', retirement: '🏖️', other_asset: '💎' };
const DEBT_COLORS = ['#8b5cf6', '#14b8a6', '#eab308', '#ef4444', '#3b82f6', '#ec4899', '#f97316'];
const EXPENSE = 'var(--dash-expense)';

/** At-a-glance dashboard: one year of net worth, cash flow and where the money sits and goes. */
export function Dashboard() {
  const today = todayISO();
  const { rows, isLoading, error } = useAccountRows();
  const snaps = useSnapshots();
  const income = useIncome();
  const cats = useCategories();
  const bills = useRecurring();
  const firstYear = Number((snaps.data?.[0]?.asOf ?? today).slice(0, 4));
  const thisYear = Number(today.slice(0, 4));
  const years = Array.from({ length: Math.max(1, thisYear - Math.min(firstYear, thisYear) + 1) }, (_, i) => thisYear - i).reverse();
  const [year, setYear] = useState(thisYear);
  const [flowPeriod, setFlowPeriod] = useState<'month' | 'year'>('month');
  const [customize, setCustomize] = useState<'pins' | 'metrics' | null>(null);
  const yStart = `${year}-01-01`;
  const yEnd = year === thisYear ? today : `${year}-12-31`;
  const exp = useExpenses(yStart, yEnd);

  const data = useMemo(() => {
    if (!rows || !snaps.data || !income.data || !cats.data || !bills.data || !exp.data) return null;
    const accts = rows.map((r) => ({ id: r.id, class: r.type.class, category: r.type.category }));
    const first = snaps.data[0]?.asOf ?? today;
    const from = first > yStart ? first : yStart;
    const nw = from <= yEnd ? seriesByCategory(accts, snaps.data, monthEnds(from, yEnd)) : [];

    // Cash flow by month, from when tracking began (income/expenses), never before.
    const groupOf = new Map(cats.data.map((c) => [c.id, c.group]));
    const nameOf = new Map(cats.data.map((c) => [c.id, c.name]));
    const trackStart = [...income.data.map((i) => i.createdAt.slice(0, 10)), ...exp.data.map((e) => e.occurredOn)].sort()[0] ?? today;
    const monthlyIncome = income.data.reduce((t, i) => t + toMonthly(i.amountCents, i.frequency), 0);
    const spendBills = bills.data.filter((b) => { const g = groupOf.get(b.categoryId); return g !== 'savings' && g !== 'investing'; });
    const billMonthly = spendBills.reduce((t, b) => t + toMonthly(b.amountCents, b.frequency), 0);
    const flowFrom = monthBounds(trackStart > yStart ? trackStart : yStart).start;
    const months = flowFrom <= yEnd ? monthEnds(flowFrom, yEnd).map((d) => d.slice(0, 7)) : [];
    const logged = new Map<string, number>();
    for (const e of exp.data) logged.set(e.occurredOn.slice(0, 7), (logged.get(e.occurredOn.slice(0, 7)) ?? 0) + e.amountCents);
    const flow = months.map((m) => {
      const inc = monthlyIncome;
      const out = billMonthly + (logged.get(m) ?? 0);
      return { m, income: inc / 100, expenses: out / 100, cash: (inc - out) / 100 };
    });
    const totIncome = flow.reduce((t, f) => t + f.income, 0) * 100;
    const totExp = flow.reduce((t, f) => t + f.expenses, 0) * 100;

    // Expenses by category for the year: bills (per month tracked) + logged.
    const byCat = new Map<string, number>();
    for (const b of spendBills) byCat.set(nameOf.get(b.categoryId) ?? 'Bills', (byCat.get(nameOf.get(b.categoryId) ?? 'Bills') ?? 0) + toMonthly(b.amountCents, b.frequency) * months.length);
    for (const e of exp.data) { const n = e.categoryId ? nameOf.get(e.categoryId) ?? 'Other' : 'Uncategorized'; byCat.set(n, (byCat.get(n) ?? 0) + e.amountCents); }
    const iconByName = new Map(cats.data.map((c) => [c.name, c.icon || defaultCategoryIcon(c.name, c.group)]));
    const expenseCats = [...byCat.entries()].map(([name, cents]) => ({ name, icon: iconByName.get(name) ?? '🧾', v: cents / 100 })).sort((a, b) => b.v - a.v).slice(0, 8);

    // Current mix (or year-end mix for past years).
    const asOf = nw.at(-1);
    const s = summarize(rows.map((r) => r.calc), today);
    const assets = (year === thisYear
      ? (['cash', 'investment', 'retirement', 'other_asset'] as AccountCategory[]).map((c) => ({ c, v: rows.filter((r) => r.type.category === c).reduce((t, r) => t + r.balanceCents, 0) }))
      : [{ c: 'cash' as const, v: asOf?.cash ?? 0 }, { c: 'investment' as const, v: asOf?.investment ?? 0 }, { c: 'retirement' as const, v: asOf?.retirement ?? 0 }, { c: 'other_asset' as const, v: asOf?.other ?? 0 }]
    ).filter((x) => x.v > 0);
    const debtByType = new Map<string, { v: number; icon: string }>();
    for (const r of rows) if (r.type.class === 'liability' && r.balanceCents > 0) {
      const cur = debtByType.get(r.type.label);
      debtByType.set(r.type.label, { v: (cur?.v ?? 0) + r.balanceCents, icon: cur?.icon ?? defaultAccountIcon(r.type) });
    }
    const debts = [...debtByType.entries()].map(([name, x]) => ({ name, v: x.v, icon: x.icon })).sort((a, b) => b.v - a.v);
    // "Where your income went": income stepped down by bills and spending, for this month and for the year.
    const savingBillsMonthly = bills.data.filter((b) => { const g = groupOf.get(b.categoryId); return g === 'savings' || g === 'investing'; })
      .reduce((t, b) => t + toMonthly(b.amountCents, b.frequency), 0);
    const steps = (nMonths: number, from: string, to: string): WaterfallStep[] => {
      if (nMonths <= 0 || monthlyIncome <= 0) return [];
      const buckets: Record<'fixed' | 'debt' | 'spend' | 'saved', Map<string, number>> = { fixed: new Map(), debt: new Map(), spend: new Map(), saved: new Map() };
      const bucketOf = (g: string | undefined) => (g === 'fixed' ? 'fixed' : g === 'debt' ? 'debt' : g === 'savings' || g === 'investing' ? 'saved' : 'spend');
      const put = (b: keyof typeof buckets, name: string, c: number) => buckets[b].set(name, (buckets[b].get(name) ?? 0) + c);
      for (const b of spendBills) put(bucketOf(groupOf.get(b.categoryId)), b.name, toMonthly(b.amountCents, b.frequency) * nMonths);
      for (const e of exp.data) {
        if (e.occurredOn < from || e.occurredOn > to) continue;
        put(bucketOf(e.categoryId ? groupOf.get(e.categoryId) : undefined), e.categoryId ? nameOf.get(e.categoryId) ?? 'Other' : 'Uncategorized', e.amountCents);
      }
      const total = (m: Map<string, number>) => [...m.values()].reduce((t, v) => t + v, 0);
      const detail = (m: Map<string, number>) => [...m.entries()].map(([name, cents]) => ({ name, cents })).sort((a, b) => b.cents - a.cents);
      const out: WaterfallStep[] = [{ key: 'inc', label: 'Income', icon: '💼', cents: monthlyIncome * nMonths, color: 'var(--accent)',
        detail: income.data.map((i) => ({ name: i.name, cents: toMonthly(i.amountCents, i.frequency) * nMonths })) }];
      const add = (key: keyof typeof buckets, label: string, icon: string, color: string) => {
        const t = total(buckets[key]);
        if (t > 0) out.push({ key, label, icon, cents: -t, color, detail: detail(buckets[key]) });
      };
      add('fixed', 'Bills', '📌', 'var(--s-cash)');
      add('debt', 'Debt', '🧾', 'var(--s-debt)');
      add('spend', 'Spending', '🛒', EXPENSE);
      add('saved', 'Saved', '🐷', 'var(--s-retirement)');
      return out;
    };
    const thisMonth = monthBounds(today);
    const waterfall = {
      month: year === thisYear && monthlyIncome > 0 && trackStart <= today ? steps(1, thisMonth.start, today) : [],
      year: steps(months.length, yStart, yEnd),
      months: months.length,
      savingBills: savingBillsMonthly,
    };
    return {
      waterfall,
      nw: nw.map((p) => ({ m: p.date.slice(0, 7), date: p.date, v: p.netWorth / 100 })),
      netWorth: year === thisYear ? s.netWorthCents : asOf?.netWorth ?? 0,
      flow, totIncome, totExp, expenseCats, assets, debts,
    };
  }, [rows, snaps.data, income.data, cats.data, bills.data, exp.data, year, yStart, yEnd, today, thisYear]);

  const err = error ?? snaps.error ?? income.error ?? cats.error ?? bills.error ?? exp.error;
  if (err) return <ErrorState error={err} />;
  if (isLoading || !data) return <Loading />;
  // A brand-new user lands on Quick setup instead of an empty dashboard (until they choose to skip it).
  if (rows && rows.length === 0 && !setupSkipped()) return <Navigate to="/setup" replace />;

  const saved = data.totIncome - data.totExp;
  const assetTotal = data.assets.reduce((t, a) => t + a.v, 0);
  const debtTotal = data.debts.reduce((t, d) => t + d.v, 0);

  return (
    <div className="dash">
      <div style={{ marginBottom: 16 }}><PaycheckPrompt /></div>
      <PinnedAccounts onCustomize={() => setCustomize('pins')} />
      <MetricStrip year={{ year, isCurrent: year === thisYear, income: data.totIncome, expenses: data.totExp }} onCustomize={() => setCustomize('metrics')} />
      {customize && <CustomizeDashboard focus={customize} onClose={() => setCustomize(null)} />}

      <div className="dash-yearbar">
        <h2>Trends</h2>
        <div className="seg" role="group" aria-label="Year for the charts below">
          {years.map((y) => <button key={y} className={y === year ? 'on' : ''} onClick={() => setYear(y)} aria-pressed={y === year}>{y}</button>)}
        </div>
      </div>

      <div className="dash-grid-2">
        <Panel title="Net worth by month">
          {data.nw.length < 2 ? <Empty text="Net worth builds month by month as you update balances." /> : (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.nw} margin={{ top: 10, right: 16, bottom: 0, left: 8 }}>
                <defs>
                  <linearGradient id="dashNw" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.55} />
                    <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.05} />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="2 4" />
                <XAxis dataKey="m" tickFormatter={ym} {...axis} />
                <YAxis tickFormatter={short} {...axis} width={64} />
                <ReferenceLine y={0} stroke="var(--ink-3)" />
                <Tooltip content={({ active, payload }) => {
                  const p = active && (payload?.[0]?.payload as { date: string; v: number } | undefined);
                  return p ? <div className="chart-tip"><div className="t">{formatDate(p.date)}</div><span className="v">{formatMoney(Math.round(p.v * 100))}</span></div> : null;
                }} />
                <Area type="monotone" dataKey="v" stroke="var(--accent)" strokeWidth={3} fill="url(#dashNw)" dot={{ r: 3, fill: 'var(--accent)' }} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </Panel>
        <Panel title="Where your income went" action={
          data.waterfall.month.length > 0 ? (
            <div className="seg" role="group" aria-label="Period">
              <button className={flowPeriod === 'month' ? 'on' : ''} onClick={() => setFlowPeriod('month')} aria-pressed={flowPeriod === 'month'}>This month</button>
              <button className={flowPeriod === 'year' ? 'on' : ''} onClick={() => setFlowPeriod('year')} aria-pressed={flowPeriod === 'year'}>{year}</button>
            </div>
          ) : undefined
        }>
          {(() => {
            const period = flowPeriod === 'month' && data.waterfall.month.length ? 'month' : 'year';
            const st = data.waterfall[period];
            if (!st.length) return <Empty text="Add your take-home pay and bills to see where your income goes." link="/cash-flow" />;
            const n = period === 'month' ? 1 : data.waterfall.months;
            return (
              <>
                <Waterfall steps={st} endLabel="Left over" endIcon="✨" />
                <p className="small muted dash-note">
                  {period === 'month' ? 'This month: planned pay, your bills, and what you’ve logged so far.' : `${data.waterfall.months} month${data.waterfall.months === 1 ? '' : 's'} tracked in ${year}.`}
                  {data.waterfall.savingBills > 0 && ` “Left over” includes ${formatMoney(data.waterfall.savingBills * n, { decimals: 0 })} you set aside for savings and investing.`}
                </p>
              </>
            );
          })()}
        </Panel>
      </div>

      <div className="dash-grid-3">
        <Panel title="Assets by category">
          <Donut total={assetTotal} items={data.assets.map((a) => ({ name: CATEGORY_LABEL[a.c], v: a.v, color: CATEGORY_COLOR[a.c]!, icon: ASSET_ICON[a.c] }))} empty="Add savings, investment or retirement accounts." />
        </Panel>
        <Panel title="Liabilities by category">
          <Donut total={debtTotal} items={data.debts.map((d, i) => ({ name: d.name, v: d.v, color: DEBT_COLORS[i % DEBT_COLORS.length]!, icon: d.icon }))} empty="No debt. Nice." />
        </Panel>
        <Panel title="Expenses by category">
          {data.expenseCats.length === 0 ? <Empty text="Log expenses or add bills to see where money goes." link="/cash-flow" /> : (
            <div className="hbars" role="list">
              {data.expenseCats.map((c) => (
                <div key={c.name} className="hbar" role="listitem" title={`${c.name} · ${year}: ${formatMoney(Math.round(c.v * 100))}`}>
                  <span className="hbar-icon" aria-hidden>{c.icon}</span>
                  <span className="hbar-name">{c.name}</span>
                  <span className="hbar-track"><span className="hbar-fill" style={{ width: `${Math.max(2, (c.v / data.expenseCats[0]!.v) * 100)}%`, background: EXPENSE }} /></span>
                  <span className="hbar-val">{formatMoney(Math.round(c.v * 100), { decimals: 0 })}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
      <p className="small muted" style={{ margin: 0, textAlign: 'center' }}>
        Income is your planned take-home pay; expenses are your bills plus logged spending, counted from when you started tracking. <Link to="/overview">Detailed overview →</Link>
      </p>
    </div>
  );
}

function Stat({ icon, label, value, hint, tone }: { icon: string; label: string; value: number; hint?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="dash-stat">
      <span className="dash-icon"><Icon name={icon} size={30} /></span>
      <div className="dash-stat-label">{label}</div>
      <div className={`dash-stat-value ${tone === 'bad' ? 'gain-neg' : ''}`}>{formatMoney(value, { decimals: 0 })}</div>
      {hint && <div className="dash-stat-hint">{hint}</div>}
    </div>
  );
}

function Panel({ title, children, legend, action }: { title: string; children: ReactNode; legend?: [string, string, 'bar' | 'line'][]; action?: ReactNode }) {
  return (
    <section className="dash-panel">
      {action ? <div className="dash-panel-head"><h2>{title}</h2>{action}</div> : <h2>{title}</h2>}
      {legend && (
        <div className="chart-legend" style={{ justifyContent: 'center', marginBottom: 6 }}>
          {legend.map(([l, c, k]) => <span key={l}><i style={{ background: c, height: k === 'bar' ? 10 : 3, width: k === 'bar' ? 10 : 16, borderRadius: k === 'bar' ? '50%' : 2 }} />{l}</span>)}
        </div>
      )}
      <div className="dash-chart">{children}</div>
    </section>
  );
}

function Donut({ total, items, empty }: { total: number; items: { name: string; v: number; color: string; icon?: string }[]; empty: string }) {
  if (total <= 0) return <Empty text={empty} />;
  return (
    <div className="dash-donut">
      <div className="dash-donut-chart">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={items} dataKey="v" nameKey="name" innerRadius="66%" outerRadius="96%" paddingAngle={items.length > 1 ? 2 : 0} stroke="var(--panel)" strokeWidth={3} startAngle={90} endAngle={-270} isAnimationActive={false}>
              {items.map((x) => <Cell key={x.name} fill={x.color} />)}
            </Pie>
            <Tooltip content={({ active, payload }) => {
              const p = active && (payload?.[0]?.payload as { name: string; v: number } | undefined);
              return p ? <div className="chart-tip"><div className="t">{p.name}</div><span className="v">{formatMoney(p.v)}</span> <span className="muted">· {((p.v / total) * 100).toFixed(1)}%</span></div> : null;
            }} />
          </PieChart>
        </ResponsiveContainer>
        <div className="dash-donut-center" title={formatMoney(total)}>{formatMoney(total, { compact: true })}</div>
      </div>
      <div className="dash-donut-legend">
        {items.map((x) => (
          <div key={x.name} title={`${x.name}: ${formatMoney(x.v)}`}>
            <span className="dot" style={{ background: x.color }} />
            <span className="legend-emoji" aria-hidden>{x.icon ?? ''}</span>
            <span className="dl-name">{x.name}</span>
            <span className="mono muted">{pct(x.v, total)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Empty({ text, link }: { text: string; link?: string }) {
  return <div className="empty small" style={{ height: '100%', display: 'grid', placeItems: 'center' }}><span>{text}{link && <> <Link to={link}>Set up →</Link></>}</span></div>;
}

function setupSkipped() {
  try { return localStorage.getItem(SETUP_SKIP_KEY) === '1'; } catch { return false; }
}

/** Whole percent, but never a misleading "0%" for something that's there. */
function pct(v: number, total: number) {
  const p = (v / total) * 100;
  return p > 0 && p < 1 ? '<1%' : `${p.toFixed(0)}%`;
}
