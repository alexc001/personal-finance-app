import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  addDays, addMonths, billsDueBetween, cumulativeSpend, formatMoney, monthBounds, monthPlan, spendingBudget, todayISO,
  type BudgetGroup,
} from '@pfa/core';
import { useCategories, useExpenses, useIncome, useRecurring } from '../lib/data';
import { Icon } from './Icon';
import { CategoryGlyph } from './Glyph';

export const GROUP_COLOR: Record<BudgetGroup | 'left', string> = {
  fixed: 'var(--s-cash)', debt: 'var(--s-debt)', savings: 'var(--s-retirement)', investing: 'var(--s-investment)', variable: 'var(--s-other)', left: 'var(--ink-3)',
};

const MONTHS_BACK = 6;
const axis = { tick: { fill: 'var(--ink-3)', fontSize: 13 }, axisLine: false, tickLine: false } as const;
const monthLabel = (iso: string, style: 'long' | 'short' = 'long') =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: style });

interface Point { day: number; spent: number | null; last: number | null; pace: number }

/**
 * "How is this month going?" — running spend through the month against an even pace to your
 * spending budget and against last month, with a month picker and per-category progress.
 */
export function SpendingPace() {
  const today = todayISO();
  const thisMonth = monthBounds(today).start;
  const months = useMemo(() => Array.from({ length: MONTHS_BACK }, (_, i) => addMonths(thisMonth, i - MONTHS_BACK + 1)), [thisMonth]);
  const [month, setMonth] = useState(thisMonth);
  const { start, end } = monthBounds(month);
  const prev = monthBounds(addMonths(start, -1));
  const isCurrent = start === thisMonth;

  const income = useIncome();
  const cats = useCategories();
  const bills = useRecurring();
  const exp = useExpenses(start, end);
  const prevExp = useExpenses(prev.start, prev.end);

  const view = useMemo(() => {
    if (!income.data || !cats.data || !bills.data || !exp.data || !prevExp.data) return null;
    const asOf = isCurrent ? today : end;
    const plan = monthPlan({ incomes: income.data, categories: cats.data, recurring: bills.data, expenses: exp.data, today: asOf });
    const budget = spendingBudget(plan);
    const cur = cumulativeSpend(exp.data, start, asOf);
    const last = cumulativeSpend(prevExp.data, prev.start);
    const days = cur.length;
    const lastTotal = last[last.length - 1] ?? 0;
    const data: Point[] = cur.map((v, i) => ({
      day: i + 1,
      spent: v == null ? null : v / 100,
      last: (last[i] ?? lastTotal) / 100,
      pace: (budget * (i + 1)) / days / 100,
    }));
    const todayIdx = isCurrent ? Number(today.slice(8, 10)) - 1 : days - 1;
    const spent = cur[todayIdx] ?? 0;
    const paceNow = Math.round((budget * (todayIdx + 1)) / days);
    const billWindow = isCurrent ? billsDueBetween(bills.data, addDays(today, 1), end) : billsDueBetween(bills.data, start, end);
    const billsCents = billWindow.reduce((t, b) => t + b.bill.amountCents, 0);
    const lastSameDay = (last[Math.min(todayIdx, last.length - 1)] ?? 0);
    const catRows = plan.categories
      .filter((c) => c.group !== 'savings' && c.group !== 'investing')
      .map((c) => ({ ...c, spendBudget: Math.max(0, c.plannedCents - c.billsCents) }))
      .filter((c) => c.spendBudget > 0 || c.spentCents > 0)
      .sort((a, b) => b.spentCents - a.spentCents || b.spendBudget - a.spendBudget);
    return { plan, budget, data, todayIdx, spent, paceNow, billsCents, billCount: billWindow.length, lastSameDay, lastTotal, catRows, days };
  }, [income.data, cats.data, bills.data, exp.data, prevExp.data, isCurrent, today, start, end, prev.start]);

  const pills = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Keep the chosen month in view when the row of months scrolls (phones).
    const el = pills.current?.querySelector<HTMLElement>('button.on');
    const box = pills.current;
    if (el && box) box.scrollTo({ left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2, behavior: 'smooth' });
  }, [month]);
  const iconById = new Map((cats.data ?? []).map((c) => [c.id, c.icon]));
  const idx = months.indexOf(month);
  const go = (d: number) => { const m = months[idx + d]; if (m) setMonth(m); };

  return (
    <div className="card pace-card">
      <div className="pace-months" ref={pills} role="tablist" aria-label="Month">
        {months.map((m) => (
          <button key={m} role="tab" aria-selected={m === month} className={m === month ? 'on' : ''} onClick={() => setMonth(m)}>
            {monthLabel(m, months.length > 4 ? 'short' : 'long')}
          </button>
        ))}
      </div>

      {!view ? <div className="empty small muted">Loading…</div> : (
        <>
          <div className="pace-head">
            <div className="pace-stats">
              <div>
                <div className="pace-label"><span className="dot" style={{ background: 'var(--accent)' }} /> {monthLabel(start)} spend</div>
                <div className="pace-value">{formatMoney(view.spent, { decimals: 0 })}</div>
              </div>
              <div>
                <div className="pace-label">
                  <span className="dot ring" /> {isCurrent ? 'Upcoming bills' : 'Bills'}
                </div>
                <div className="pace-value">{formatMoney(view.billsCents, { decimals: 0 })} <Link to="/cash-flow" className="pace-link">See details</Link></div>
              </div>
            </div>
            <PaceBadge spent={view.spent} paceNow={view.paceNow} budget={view.budget} isCurrent={isCurrent} />
          </div>

          <div className="pace-chart-wrap">
            <button className="pace-arrow left" onClick={() => go(-1)} disabled={idx <= 0} aria-label="Previous month"><Icon name="back" size={20} /></button>
            <div className="pace-chart" role="img" aria-label={`Spending so far in ${monthLabel(start)}: ${formatMoney(view.spent)}, against a budget of ${formatMoney(view.budget)}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={view.data} margin={{ top: 30, right: 16, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis dataKey="day" type="number" domain={[1, view.days]} ticks={[1, 7, 14, 21, view.days]} {...axis} />
                  <YAxis tickFormatter={(v: number) => formatMoney(v * 100, { compact: true })} {...axis} width={56} />
                  <Tooltip
                    cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }}
                    content={({ active, payload }) => {
                      const p = active ? (payload?.[0]?.payload as Point | undefined) : undefined;
                      if (!p) return null;
                      return (
                        <div className="chart-tip">
                          <div className="t">{monthLabel(start, 'short')} {p.day}</div>
                          {p.spent != null && <div className="tip-row"><span className="dot" style={{ background: 'var(--accent)' }} />Spent so far <b>{formatMoney(p.spent * 100, { decimals: 0 })}</b></div>}
                          <div className="tip-row"><span className="dot" style={{ background: 'var(--ink-3)', opacity: 0.5 }} />{monthLabel(prev.start, 'short')}, same day <b>{formatMoney((p.last ?? 0) * 100, { decimals: 0 })}</b></div>
                          {view.budget > 0 && <div className="tip-row"><span className="dash-swatch" />Even pace <b>{formatMoney(p.pace * 100, { decimals: 0 })}</b></div>}
                        </div>
                      );
                    }}
                  />
                  {view.budget > 0 && <Line dataKey="pace" stroke="var(--ink-3)" strokeWidth={1.5} strokeDasharray="5 5" dot={false} activeDot={false} isAnimationActive={false} />}
                  <Line dataKey="last" stroke="var(--ink-3)" strokeOpacity={0.4} strokeWidth={2} type="monotone" dot={false} activeDot={false} isAnimationActive={false} />
                  <Line dataKey="spent" stroke="var(--accent)" strokeWidth={2.5} type="monotone" dot={false} connectNulls={false}
                    activeDot={{ r: 5, fill: 'var(--panel)', stroke: 'var(--accent)', strokeWidth: 2 }} />
                  {isCurrent && (
                    <>
                      <ReferenceLine x={view.todayIdx + 1} stroke="var(--ink-3)" strokeDasharray="3 4"
                        label={{ position: 'top', content: (props) => { const vb = (props as { viewBox?: { x?: number; y?: number } }).viewBox; return <TodayTag x={vb?.x ?? 0} y={vb?.y ?? 0} />; } }} />
                      <ReferenceDot x={view.todayIdx + 1} y={view.spent / 100} r={5} fill="var(--panel)" stroke="var(--accent)" strokeWidth={2} />
                    </>
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <button className="pace-arrow right" onClick={() => go(1)} disabled={idx >= months.length - 1} aria-label="Next month"><Icon name="back" size={20} /></button>
          </div>
          <div className="pace-legend">
            <span><span className="dot" style={{ background: 'var(--accent)' }} />{monthLabel(start)}</span>
            <span><span className="dot" style={{ background: 'var(--ink-3)', opacity: 0.5 }} />{monthLabel(prev.start)} ({formatMoney(view.lastTotal, { decimals: 0 })})</span>
            {view.budget > 0 && <span><span className="dash-swatch" />Even pace to {formatMoney(view.budget, { decimals: 0 })}</span>}
          </div>

          <div className="pace-cats-head">
            <h2>Categories</h2>
            <a href="#budget-amounts" className="pace-link">Manage</a>
          </div>
          {view.catRows.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>Set monthly amounts for categories like groceries or dining below, and log expenses to see them here.</p>
          ) : (
            <div className="pace-cats">
              {view.catRows.map((c) => {
                const over = c.spendBudget > 0 && c.spentCents > c.spendBudget;
                const pct = c.spendBudget > 0 ? Math.min(100, (c.spentCents / c.spendBudget) * 100) : 100;
                return (
                  <div key={c.id} className="pace-cat">
                    <CategoryGlyph category={{ name: c.name, group: c.group, icon: iconById.get(c.id) }} size={46} />
                    <div className="pace-cat-body">
                      <div className="pace-cat-top">
                        <b>{c.name}</b>
                        <b className={over ? 'gain-neg' : ''}>
                          {c.spendBudget === 0 ? formatMoney(c.spentCents, { decimals: 0 }) : over ? `${formatMoney(c.spentCents - c.spendBudget, { decimals: 0 })} over` : `${formatMoney(c.spendBudget - c.spentCents, { decimals: 0 })} left`}
                        </b>
                      </div>
                      <div className="small muted">
                        {c.spendBudget > 0 ? `${formatMoney(c.spentCents, { decimals: 0 })} of ${formatMoney(c.spendBudget, { decimals: 0 })} budgeted` : 'No budget set'}
                      </div>
                      <div className="meter"><span style={{ width: `${pct}%`, background: over ? 'var(--bad)' : c.spendBudget === 0 ? 'var(--ink-3)' : 'var(--accent)' }} /></div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function PaceBadge({ spent, paceNow, budget, isCurrent }: { spent: number; paceNow: number; budget: number; isCurrent: boolean }) {
  if (budget <= 0) return <a href="#budget-amounts" className="pace-badge">Set a budget</a>;
  const diff = isCurrent ? spent - paceNow : spent - budget;
  const ahead = diff > 0;
  const text = isCurrent
    ? Math.abs(diff) < budget * 0.03 ? 'Right on pace' : ahead ? `${formatMoney(diff, { decimals: 0 })} ahead of pace` : `${formatMoney(-diff, { decimals: 0 })} under pace`
    : ahead ? `${formatMoney(diff, { decimals: 0 })} over budget` : `${formatMoney(-diff, { decimals: 0 })} under budget`;
  return (
    <div className={`pace-badge ${ahead && Math.abs(diff) >= budget * 0.03 ? 'warn' : 'good'}`}>
      <span aria-hidden>{ahead && Math.abs(diff) >= budget * 0.03 ? '▲' : '✓'}</span> {text}
    </div>
  );
}

function TodayTag({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x}, ${y - 16})`}>
      <rect x={-24} y={-11} width={48} height={22} rx={6} fill="var(--ink)" />
      <text x={0} y={4} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--panel)">Today</text>
    </g>
  );
}
