import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  DASH_METRICS, DEFAULT_DASH_METRICS, addMonths, creditCardStatus, effectiveRatePpm, formatDate, formatMoney, gainBreakdown, monthBounds,
  payoffWithPayment, summarize, toMonthly, todayISO, type DashMetric, type DashboardPrefs, type SnapshotDTO,
} from '@pfa/core';
import { api } from '../lib/api';
import { useAccountRows, useExpenses, useIncome, useRecurring, useSnapshots, type AccountRow } from '../lib/data';
import { CATEGORY_COLOR, relativeAge } from '../lib/format';
import { loanPayments } from '../lib/loans';
import { Sparkline } from '../charts/Sparkline';
import { Dialog } from './Dialog';
import { AccountGlyph, InstitutionBadge } from './Glyph';
import { useToast } from './Toast';

export const useDashPrefs = () => {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  return { prefs: me.data?.dashboard ?? null, loaded: !me.isLoading };
};

/** With nothing pinned yet: your main checking, savings, a card and a retirement or investment account. */
export function defaultPins(rows: AccountRow[]): string[] {
  const pick = (f: (r: AccountRow) => boolean) => rows.find(f)?.id;
  const out = [
    pick((r) => r.type.key === 'checking') ?? pick((r) => r.type.category === 'cash'),
    pick((r) => r.type.key === 'savings' || r.type.key === 'hysa'),
    pick((r) => r.type.key === 'credit_card' && r.balanceCents > 0) ?? pick((r) => r.type.key === 'credit_card'),
    pick((r) => r.type.category === 'retirement') ?? pick((r) => r.type.category === 'investment'),
  ].filter((x): x is string => !!x);
  for (const r of rows) if (out.length < 4 && !out.includes(r.id)) out.push(r.id);
  return [...new Set(out)].slice(0, 4);
}

// ---------- Pinned accounts ----------

export function PinnedAccounts({ onCustomize }: { onCustomize: () => void }) {
  const { rows } = useAccountRows();
  const snaps = useSnapshots();
  const bills = useRecurring();
  const { prefs } = useDashPrefs();
  if (!rows?.length) return null;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ids = (prefs?.pins.length ? prefs.pins : defaultPins(rows)).filter((id) => byId.has(id));
  const pay = loanPayments(rows, bills.data ?? []);
  return (
    <section className="pins">
      <div className="pins-head">
        <h2>Your accounts</h2>
        <button className="ghost small" onClick={onCustomize}>⚙️ Customize</button>
      </div>
      <div className="pins-grid">
        {ids.map((id) => <PinCard key={id} a={byId.get(id)!} snaps={snaps.data ?? []} payCents={pay.get(id)?.cents ?? null} />)}
        {ids.length < 4 && <button className="pin-card pin-add" onClick={onCustomize}><span>＋</span>Pin an account</button>}
      </div>
    </section>
  );
}

function PinCard({ a, snaps, payCents }: { a: AccountRow; snaps: SnapshotDTO[]; payCents: number | null }) {
  const today = todayISO();
  const color = CATEGORY_COLOR[a.type.category];
  const liab = a.type.class === 'liability';
  const trend = useMemo(() => {
    const perDay = new Map<string, number>();
    for (const s of snaps) if (s.accountId === a.id) perDay.set(s.asOf, s.balanceCents);
    return [...perDay.entries()].sort((x, y) => x[0].localeCompare(y[0])).slice(-24).map(([, v]) => v);
  }, [snaps, a.id]);
  const age = relativeAge(a.balanceAsOf);

  let sub: React.ReactNode = <span className={`tag ${age.tone}`}>{age.text}</span>;
  let meter: number | null = null;
  if (a.type.category === 'cash' && a.pendingCount) {
    sub = <span><span className="pin-pending">⏳ {a.pendingCount} pending</span> · bank shows <b>{formatMoney(a.balanceCents - a.pendingCents)}</b></span>;
  } else if (a.type.category === 'cash') {
    sub = <span>✓ Matches your bank · {age.text.toLowerCase()}</span>;
  } else if (a.type.key === 'credit_card') {
    const c = creditCardStatus({ balanceCents: a.balanceCents, limitCents: a.creditLimitCents ?? 0, statementDay: a.statementDay, dueDay: a.dueDay, today });
    if (c) { meter = c.utilization; sub = <span>{(c.utilization * 100).toFixed(0)}% of {formatMoney(c.limitCents, { decimals: 0 })}{c.nextDue ? ` · due ${formatDate(c.nextDue, 'short')}` : ''}</span>; }
    if (a.pendingCount) sub = <span><span className="pin-pending">⏳ {a.pendingCount} pending</span> · {sub}</span>;
  } else if (liab) {
    const proj = payCents ? payoffWithPayment(a.balanceCents, effectiveRatePpm(a.ratePpm, a.promoRatePpm, a.promoEndsOn, today), payCents) : null;
    sub = proj?.months != null ? <span>{formatMoney(payCents!)}/mo · paid off {formatDate(addMonths(today, proj.months), 'short')} {addMonths(today, proj.months).slice(0, 4)}</span> : <span>{a.ratePpm != null ? `${(a.ratePpm / 10_000).toFixed(2)}% APR` : 'Owed'}</span>;
  } else {
    const g = gainBreakdown(a.balanceCents, a.contributedCents, a.employerContributedCents);
    if (g) sub = <span className={g.gainCents >= 0 ? 'gain-pos' : 'gain-neg'}>{formatMoney(g.gainCents, { sign: true, decimals: 0 })}{g.gainPct != null ? ` (${(g.gainPct * 100).toFixed(1)}%)` : ''} growth</span>;
  }

  return (
    <Link to={`/accounts/${a.id}`} className="pin-card" style={{ ['--pin' as string]: color }}>
      <div className="pin-top">
        <AccountGlyph account={a} size={40} />
        <div className="pin-name">
          <b>{a.name}</b>
          <span className="small">{a.institution ? <><InstitutionBadge name={a.institution} size={14} /> {a.institution}</> : a.type.label}</span>
        </div>
      </div>
      <div className="pin-label">{liab ? 'Owed' : a.type.category === 'cash' ? 'Available' : 'Value'}</div>
      <div className="pin-value">{formatMoney(a.balanceCents)}</div>
      {meter != null && <div className="pin-meter"><span style={{ width: `${Math.min(100, meter * 100)}%`, background: meter >= 0.3 ? 'var(--warn)' : 'var(--good)' }} /></div>}
      <div className="pin-sub small">{sub}</div>
      <Sparkline values={trend} color={color} className="pin-spark" label={`${a.name} trend`} />
    </Link>
  );
}

// ---------- Metric strip ----------

export const METRIC_INFO: Record<DashMetric, { label: string; icon: string; about: string }> = {
  net_worth: { label: 'Net worth', icon: '💰', about: 'Everything you own minus everything you owe' },
  cash: { label: 'Cash', icon: '🏦', about: 'Checking and savings together (and what the bank shows)' },
  debt: { label: 'Total debt', icon: '💳', about: 'Cards and loans together' },
  invested: { label: 'Invested', icon: '📈', about: 'Investment and retirement accounts' },
  left_month: { label: 'Left this month', icon: '🧮', about: 'Take-home minus bills and spending so far' },
  spent_month: { label: 'Spent this month', icon: '🛒', about: 'Purchases you logged this month' },
  bills_month: { label: 'Bills per month', icon: '🧾', about: 'All recurring bills, per month' },
  interest_day: { label: 'Interest per day', icon: '🔥', about: 'What your debts add each day' },
  credit_used: { label: 'Credit used', icon: '📊', about: 'Card balances against your total limits' },
  savings_rate: { label: 'Savings rate', icon: '🐷', about: 'Share of take-home left after bills and spending' },
  income_year: { label: 'Income this year', icon: '💼', about: 'Planned take-home since January' },
  expenses_year: { label: 'Expenses this year', icon: '📉', about: 'Bills and logged spending since January' },
  saved_year: { label: 'Saved this year', icon: '🏆', about: 'Income minus expenses since January' },
};

export interface YearTotals { year: number; isCurrent: boolean; income: number; expenses: number }

export function MetricStrip({ year, onCustomize }: { year: YearTotals; onCustomize: () => void }) {
  const { rows } = useAccountRows();
  const income = useIncome();
  const bills = useRecurring();
  const today = todayISO();
  const { start } = monthBounds(today);
  const exp = useExpenses(start, today);
  const { prefs } = useDashPrefs();
  if (!rows) return null;
  const metrics = prefs?.metrics.length ? prefs.metrics as DashMetric[] : DEFAULT_DASH_METRICS;
  const s = summarize(rows.map((r) => r.calc), today);
  const monthlyIncome = (income.data ?? []).reduce((t, i) => t + toMonthly(i.amountCents, i.frequency), 0);
  const monthlyBills = (bills.data ?? []).reduce((t, b) => t + toMonthly(b.amountCents, b.frequency), 0);
  const spent = (exp.data ?? []).reduce((t, e) => t + e.amountCents, 0);
  const cash = rows.filter((r) => r.type.category === 'cash');
  const pending = cash.reduce((t, r) => t + r.pendingCents, 0);
  const cards = rows.filter((r) => r.type.key === 'credit_card');
  const cardBal = cards.reduce((t, r) => t + Math.max(0, r.balanceCents), 0);
  const cardLim = cards.reduce((t, r) => t + (r.creditLimitCents ?? 0), 0);
  const left = monthlyIncome - monthlyBills - spent;
  const savedYear = year.income - year.expenses;

  const value = (m: DashMetric): { v: string; hint: string; tone?: 'good' | 'bad' } => {
    switch (m) {
      case 'net_worth': return { v: formatMoney(s.netWorthCents, { decimals: 0 }), hint: 'Today', tone: s.netWorthCents < 0 ? 'bad' : undefined };
      case 'cash': return { v: formatMoney(s.cashCents, { decimals: 0 }), hint: pending ? `Bank shows ${formatMoney(s.cashCents - pending, { decimals: 0 })}` : `${cash.length} account${cash.length === 1 ? '' : 's'}` };
      case 'debt': return { v: formatMoney(s.totalDebtCents, { decimals: 0 }), hint: `${rows.filter((r) => r.type.class === 'liability' && r.balanceCents > 0).length} cards and loans` };
      case 'invested': return { v: formatMoney(s.investmentsCents + s.retirementCents, { decimals: 0 }), hint: s.investmentGainCents ? `${formatMoney(s.investmentGainCents, { sign: true, decimals: 0 })} growth` : 'Investments + retirement' };
      case 'left_month': return { v: formatMoney(left, { decimals: 0 }), hint: monthlyIncome ? 'After bills and spending' : 'Add income first', tone: left < 0 ? 'bad' : 'good' };
      case 'spent_month': return { v: formatMoney(spent, { decimals: 0 }), hint: `${exp.data?.length ?? 0} purchases logged` };
      case 'bills_month': return { v: formatMoney(monthlyBills, { decimals: 0 }), hint: `${bills.data?.length ?? 0} recurring` };
      case 'interest_day': return { v: formatMoney(Math.round(s.debtDailyInterest), { decimals: 2 }), hint: `${formatMoney(s.debtDailyInterest * 30.44, { decimals: 0 })} a month`, tone: s.debtDailyInterest > 0 ? 'bad' : undefined };
      case 'credit_used': return cardLim ? { v: `${((cardBal / cardLim) * 100).toFixed(0)}%`, hint: `${formatMoney(cardBal, { decimals: 0 })} of ${formatMoney(cardLim, { decimals: 0 })}`, tone: cardBal / cardLim >= 0.3 ? 'bad' : 'good' } : { v: '—', hint: 'Add card limits' };
      case 'savings_rate': return monthlyIncome ? { v: `${Math.round((left / monthlyIncome) * 100)}%`, hint: 'This month so far', tone: left < 0 ? 'bad' : 'good' } : { v: '—', hint: 'Add income first' };
      case 'income_year': return { v: formatMoney(year.income, { decimals: 0 }), hint: 'Take-home, planned' };
      case 'expenses_year': return { v: formatMoney(year.expenses, { decimals: 0 }), hint: 'Bills + logged' };
      case 'saved_year': return { v: formatMoney(savedYear, { decimals: 0 }), hint: 'Income − expenses', tone: savedYear < 0 ? 'bad' : 'good' };
    }
  };

  return (
    <section aria-label="Key numbers">
    <div className="pins-head"><h2>At a glance</h2><button className="ghost small" onClick={onCustomize}>⚙️ Choose numbers</button></div>
    <div className="dash-top">
      {metrics.map((m) => {
        const x = value(m);
        return (
          <div key={m} className="dash-stat" title={METRIC_INFO[m].about}>
            <div className="dash-stat-head"><span className="dash-icon" aria-hidden>{METRIC_INFO[m].icon}</span><span className="dash-stat-label">{m.endsWith('_year') && !year.isCurrent ? METRIC_INFO[m].label.replace('this year', `in ${year.year}`) : METRIC_INFO[m].label}</span></div>
            <div className={`dash-stat-value ${x.tone === 'bad' ? 'gain-neg' : x.tone === 'good' ? 'tone-good' : ''}`}>{x.v}</div>
            <div className="dash-stat-hint">{x.hint}</div>
          </div>
        );
      })}
    </div>
    </section>
  );
}

// ---------- Customize ----------

export function CustomizeDashboard({ onClose, focus }: { onClose: () => void; focus: 'pins' | 'metrics' }) {
  const { rows } = useAccountRows();
  const { prefs } = useDashPrefs();
  const qc = useQueryClient();
  const toast = useToast();
  const [pins, setPins] = useState<string[]>(prefs?.pins.length ? prefs.pins : defaultPins(rows ?? []));
  const [metrics, setMetrics] = useState<DashMetric[]>(prefs?.metrics.length ? prefs.metrics as DashMetric[] : DEFAULT_DASH_METRICS);
  const [tab, setTab] = useState(focus);
  const [busy, setBusy] = useState(false);
  const togglePin = (id: string) => setPins(pins.includes(id) ? pins.filter((x) => x !== id) : pins.length < 4 ? [...pins, id] : pins);
  const toggleMetric = (m: DashMetric) => setMetrics(metrics.includes(m) ? metrics.filter((x) => x !== m) : metrics.length < 4 ? [...metrics, m] : metrics);
  const move = <T,>(list: T[], i: number, d: number) => { const n = [...list]; const j = i + d; if (j < 0 || j >= n.length) return n; [n[i], n[j]] = [n[j]!, n[i]!]; return n; };
  const save = async () => {
    setBusy(true);
    try {
      const body: DashboardPrefs = { pins, metrics: metrics.length ? metrics : DEFAULT_DASH_METRICS };
      await api.saveDashboard(body);
      await qc.invalidateQueries({ queryKey: ['me'] });
      toast('Dashboard updated');
      onClose();
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const byId = new Map((rows ?? []).map((r) => [r.id, r]));
  return (
    <Dialog open wide title="Customize your dashboard" onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={busy} onClick={save}>Save</button></>}>
      <div className="seg" role="tablist" style={{ marginBottom: 14 }}>
        <button className={tab === 'pins' ? 'on' : ''} onClick={() => setTab('pins')}>🏦 Accounts ({pins.length}/4)</button>
        <button className={tab === 'metrics' ? 'on' : ''} onClick={() => setTab('metrics')}>📊 Numbers ({metrics.length}/4)</button>
      </div>
      {tab === 'pins' ? (
        <div className="cust-grid">
          <div>
            <div className="small muted" style={{ marginBottom: 6 }}>Pick up to 4 accounts to keep in view</div>
            <div className="checklist" style={{ maxHeight: 360 }}>
              {(rows ?? []).map((r) => (
                <label key={r.id} className="check-row">
                  <input type="checkbox" checked={pins.includes(r.id)} disabled={!pins.includes(r.id) && pins.length >= 4} onChange={() => togglePin(r.id)} />
                  <AccountGlyph account={r} size={24} />
                  <span className="grow">{r.name}<span className="small muted"> · {r.type.label}</span></span>
                  <span className="num small">{formatMoney(r.balanceCents, { decimals: 0 })}</span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <div className="small muted" style={{ marginBottom: 6 }}>Order on the dashboard</div>
            <ol className="cust-order">
              {pins.map((id, i) => byId.get(id) && (
                <li key={id}>
                  <span className="grow">{byId.get(id)!.name}</span>
                  <button className="icon ghost" aria-label="Move up" disabled={i === 0} onClick={() => setPins(move(pins, i, -1))}>↑</button>
                  <button className="icon ghost" aria-label="Move down" disabled={i === pins.length - 1} onClick={() => setPins(move(pins, i, 1))}>↓</button>
                </li>
              ))}
              {!pins.length && <li className="muted small">Nothing pinned: your main checking, savings, a card and retirement are shown.</li>}
            </ol>
          </div>
        </div>
      ) : (
        <div className="cust-grid">
          <div>
            <div className="small muted" style={{ marginBottom: 6 }}>Pick up to 4 numbers for the top strip</div>
            <div className="checklist" style={{ maxHeight: 360 }}>
              {DASH_METRICS.map((m) => (
                <label key={m} className="check-row">
                  <input type="checkbox" checked={metrics.includes(m)} disabled={!metrics.includes(m) && metrics.length >= 4} onChange={() => toggleMetric(m)} />
                  <span aria-hidden>{METRIC_INFO[m].icon}</span>
                  <span className="grow"><b style={{ fontWeight: 500 }}>{METRIC_INFO[m].label}</b><span className="small muted"> · {METRIC_INFO[m].about}</span></span>
                </label>
              ))}
            </div>
          </div>
          <div>
            <div className="small muted" style={{ marginBottom: 6 }}>Order</div>
            <ol className="cust-order">
              {metrics.map((m, i) => (
                <li key={m}>
                  <span className="grow">{METRIC_INFO[m].icon} {METRIC_INFO[m].label}</span>
                  <button className="icon ghost" aria-label="Move up" disabled={i === 0} onClick={() => setMetrics(move(metrics, i, -1))}>↑</button>
                  <button className="icon ghost" aria-label="Move down" disabled={i === metrics.length - 1} onClick={() => setMetrics(move(metrics, i, 1))}>↓</button>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Dialog>
  );
}
