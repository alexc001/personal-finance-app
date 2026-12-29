import { useMemo, useState } from 'react';
import {
  Area, AreaChart, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import {
  FREQUENCIES, FREQUENCY_LABEL, compareSnapshotsDesc, formatDate, formatMoney, percentToPpm, ppmToPercent, projectRange, todayISO,
  type Frequency, type ProjectionInput, type ScenarioDTO,
} from '@pfa/core';
import { api } from '../lib/api';
import { useAccount, useAccountRows, useScenarios, useWrite, type AccountRow } from '../lib/data';
import { kindOf } from '../lib/accountKinds';
import { MoneyInput } from '../components/MoneyInput';
import { ErrorState, Loading } from '../components/States';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';

interface Form {
  name: string;
  accountId: string | null;
  initialCents: number | null;
  rate: string;
  rateKind: 'guaranteed' | 'estimate';
  range: string;
  contributionCents: number | null;
  frequency: Frequency;
  employerCents: number | null;
  increase: string;
  years: number;
  oneTime: { year: number; amountCents: number | null; withdraw: boolean }[];
  withdrawOn: boolean;
  withdrawYear: number;
  withdrawMonthlyCents: number | null;
}

const BLANK: Form = {
  name: 'New scenario', accountId: null, initialCents: 1_000_000, rate: '4', rateKind: 'guaranteed', range: '2',
  contributionCents: 50_000, frequency: 'monthly', employerCents: null, increase: '0', years: 10, oneTime: [],
  withdrawOn: false, withdrawYear: 20, withdrawMonthlyCents: null,
};

const num = (s: string) => (s.trim() === '' || !Number.isFinite(Number(s)) ? 0 : Math.max(0, Number(s)));

function fromAccount(a: AccountRow): Form {
  const est = a.type.rateKind === 'expected_return';
  const k = kindOf(a.type);
  return {
    ...BLANK,
    name: `${a.name} projection`,
    accountId: a.id,
    initialCents: a.balanceCents,
    rate: a.ratePpm != null ? String(ppmToPercent(a.ratePpm)) : est ? '7' : '4',
    rateKind: est ? 'estimate' : 'guaranteed',
    contributionCents: a.contributionCents || null,
    frequency: a.contributionFrequency === 'none' ? 'monthly' : a.contributionFrequency,
    employerCents: k.employer ? a.employerContributionCents || null : null,
    years: est ? 20 : 10,
  };
}

function fromScenario(s: ScenarioDTO): Form {
  const i = s.inputs;
  return {
    name: s.name, accountId: s.accountId, initialCents: i.initialCents, rate: String(ppmToPercent(i.annualRatePpm)), rateKind: i.rateKind,
    range: String(ppmToPercent(i.rangePpm)), contributionCents: i.contributionCents, frequency: i.contributionFrequency,
    employerCents: i.employerContributionCents || null, increase: String(ppmToPercent(i.annualIncreasePpm)), years: i.years,
    oneTime: i.oneTime.map((o) => ({ year: Math.floor((o.month - 1) / 12) + 1, amountCents: Math.abs(o.amountCents), withdraw: o.amountCents < 0 })),
    withdrawOn: !!i.withdrawal, withdrawYear: i.withdrawal?.startYear ?? 20, withdrawMonthlyCents: i.withdrawal?.monthlyCents ?? null,
  };
}

function toInputs(f: Form) {
  return {
    initialCents: f.initialCents ?? 0,
    annualRatePpm: Math.min(500_000, percentToPpm(num(f.rate))),
    rateKind: f.rateKind,
    contributionCents: f.contributionCents ?? 0,
    contributionFrequency: f.frequency,
    employerContributionCents: f.employerCents ?? 0,
    annualIncreasePpm: Math.min(500_000, percentToPpm(num(f.increase))),
    years: Math.min(60, Math.max(1, f.years)),
    oneTime: f.oneTime.filter((o) => o.amountCents).map((o) => ({ month: (Math.max(1, o.year) - 1) * 12 + 1, amountCents: (o.withdraw ? -1 : 1) * (o.amountCents ?? 0) })),
    withdrawal: f.withdrawOn && f.withdrawMonthlyCents ? { startYear: f.withdrawYear, monthlyCents: f.withdrawMonthlyCents } : null,
    rangePpm: Math.min(100_000, percentToPpm(num(f.range))),
  };
}

const T = (d: string) => Date.parse(`${d}T00:00:00Z`);
const axisDate = (t: number) => new Date(t).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', year: '2-digit' });

export function Simulator() {
  const { rows, isLoading, error } = useAccountRows();
  const scenarios = useScenarios();
  const [form, setForm] = useState<Form>(BLANK);
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  const toast = useToast();
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const today = todayISO();
  const inputs = toInputs(form);
  const result = useMemo(() => {
    const p: ProjectionInput = { ...inputs, startDate: today, withdrawal: inputs.withdrawal ?? null };
    return projectRange(p, inputs.rangePpm);
  }, [JSON.stringify(inputs), today]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useWrite(async () => {
    const body = { name: form.name.trim() || 'Scenario', accountId: form.accountId, inputs };
    return scenarioId ? api.updateScenario(scenarioId, body) : api.createScenario(body);
  });
  const remove = useWrite((id: string) => api.deleteScenario(id));

  if (error || scenarios.error) return <ErrorState error={error ?? scenarios.error} />;
  if (isLoading || !rows) return <Loading />;

  const assets = rows.filter((r) => r.type.class === 'asset');
  const { base, low, high } = result;
  const isEst = form.rateKind === 'estimate';
  const putIn = base.totalContributedCents + base.totalEmployerCents;
  const growth = base.finalCents - putIn;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Growth simulator</h1>
          <p>See how a balance grows with contributions, interest and time. Change anything and the results update instantly.</p>
        </div>
        <div className="row">
          <button onClick={() => { setForm(BLANK); setScenarioId(null); }}><Icon name="plus" size={16} /> New</button>
          <button className="primary" disabled={save.isPending} onClick={() => save.mutate(undefined, {
            onSuccess: (s) => { setScenarioId(s.id); toast(scenarioId ? 'Scenario updated' : 'Scenario saved'); },
          })}>{scenarioId ? 'Save changes' : 'Save scenario'}</button>
        </div>
      </div>

      <div className="grid sim-grid" style={{ alignItems: 'start' }}>
        {/* ---------- Inputs ---------- */}
        <div className="stack">
          <div className="card">
            <div className="form-grid pair-grid">
              <label className="field full">Start from
                <select value={form.accountId ?? ''} onChange={(e) => {
                  const a = assets.find((x) => x.id === e.target.value);
                  setScenarioId(null);
                  setForm(a ? fromAccount(a) : { ...BLANK });
                }}>
                  <option value="">A blank scenario</option>
                  {assets.map((a) => <option key={a.id} value={a.id}>{a.name} · {formatMoney(a.balanceCents, { decimals: 0 })}</option>)}
                </select>
              </label>
              <label className="field full">Scenario name<input value={form.name} onChange={(e) => set('name', e.target.value)} maxLength={80} /></label>

              <div className="field full">Rate type
                <div className="seg" role="group" aria-label="Rate type" style={{ width: '100%' }}>
                  <button style={{ flex: 1 }} className={!isEst ? 'on' : ''} onClick={() => set('rateKind', 'guaranteed')} aria-pressed={!isEst}>Savings APY</button>
                  <button style={{ flex: 1 }} className={isEst ? 'on' : ''} onClick={() => set('rateKind', 'estimate')} aria-pressed={isEst}>Market return</button>
                </div>
                <span className="hint">{isEst ? 'A hypothetical average return. Shown as a range, never a promise.' : 'The yield your bank pays. It can change, but it isn’t a market bet.'}</span>
              </div>
              <label className="field">{isEst ? 'Average return %' : 'APY %'}
                <input className="rate" inputMode="decimal" value={form.rate} onChange={(e) => set('rate', e.target.value)} />
              </label>
              {isEst ? (
                <label className="field">Range ± %<input className="rate" inputMode="decimal" value={form.range} onChange={(e) => set('range', e.target.value)} /></label>
              ) : <div />}

              <label className="field full">Starting balance<MoneyInput value={form.initialCents} onChange={(v) => set('initialCents', v)} /></label>
              <label className="field">You add<MoneyInput value={form.contributionCents} onChange={(v) => set('contributionCents', v)} /></label>
              <label className="field">How often
                <select value={form.frequency} onChange={(e) => set('frequency', e.target.value as Frequency)}>
                  {FREQUENCIES.filter((f) => f !== 'none').map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}
                </select>
              </label>
              <label className="field">Employer adds <span className="hint">Same schedule</span><MoneyInput value={form.employerCents} onChange={(v) => set('employerCents', v)} /></label>
              <label className="field">Raise each year % <span className="hint">Contributions grow</span>
                <input className="rate" inputMode="decimal" value={form.increase} onChange={(e) => set('increase', e.target.value)} />
              </label>
              <label className="field full">
                <span className="row" style={{ justifyContent: 'space-between' }}><span>Years</span><span className="mono">{form.years}</span></span>
                <input type="range" min={1} max={50} value={form.years} onChange={(e) => set('years', Number(e.target.value))} style={{ padding: 0, minHeight: 28 }} />
              </label>
            </div>
          </div>

          <div className="card">
            <div className="card-head"><h3>One-time deposits & withdrawals</h3>
              <button className="ghost" onClick={() => set('oneTime', [...form.oneTime, { year: 1, amountCents: null, withdraw: false }])}><Icon name="plus" size={14} /> Add</button>
            </div>
            {form.oneTime.length === 0 && <p className="small muted" style={{ margin: 0 }}>A bonus, a tax refund, or money you'll take out for a house.</p>}
            <div className="stack" style={{ gap: 8 }}>
              {form.oneTime.map((o, i) => (
                <div key={i} className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
                  <select value={o.withdraw ? 'w' : 'd'} style={{ width: 92 }} onChange={(e) => set('oneTime', form.oneTime.map((x, j) => j === i ? { ...x, withdraw: e.target.value === 'w' } : x))}>
                    <option value="d">Add</option><option value="w">Take out</option>
                  </select>
                  <MoneyInput value={o.amountCents} onChange={(v) => set('oneTime', form.oneTime.map((x, j) => j === i ? { ...x, amountCents: v } : x))} ariaLabel="Amount" />
                  <select value={o.year} style={{ width: 92 }} aria-label="Year" onChange={(e) => set('oneTime', form.oneTime.map((x, j) => j === i ? { ...x, year: Number(e.target.value) } : x))}>
                    {Array.from({ length: form.years }, (_, y) => <option key={y} value={y + 1}>Year {y + 1}</option>)}
                  </select>
                  <button className="icon ghost danger" aria-label="Remove" onClick={() => set('oneTime', form.oneTime.filter((_, j) => j !== i))}><Icon name="close" size={14} /></button>
                </div>
              ))}
            </div>
            <label className="row" style={{ gap: 8, marginTop: 14, fontSize: 14, flexWrap: 'nowrap' }}>
              <input type="checkbox" checked={form.withdrawOn} onChange={(e) => set('withdrawOn', e.target.checked)} style={{ width: 18, minHeight: 18 }} />
              Start monthly withdrawals (contributions stop)
            </label>
            {form.withdrawOn && (
              <div className="form-grid" style={{ marginTop: 10 }}>
                <label className="field">From year<input type="number" min={0} max={form.years} value={form.withdrawYear} onChange={(e) => set('withdrawYear', Number(e.target.value))} /></label>
                <label className="field">Per month<MoneyInput value={form.withdrawMonthlyCents} onChange={(v) => set('withdrawMonthlyCents', v)} /></label>
              </div>
            )}
          </div>

          {!!scenarios.data?.length && (
            <div className="card">
              <div className="card-head"><h3>Saved scenarios</h3></div>
              <div className="stack" style={{ gap: 4 }}>
                {scenarios.data.map((s) => (
                  <div key={s.id} className="row" style={{ flexWrap: 'nowrap' }}>
                    <button className={`ghost ${scenarioId === s.id ? 'on' : ''}`} style={{ flex: 1, justifyContent: 'flex-start', fontWeight: scenarioId === s.id ? 600 : 400 }}
                      onClick={() => { setForm(fromScenario(s)); setScenarioId(s.id); }}>{s.name}</button>
                    <button className="icon ghost danger" aria-label={`Delete ${s.name}`} onClick={() => remove.mutate(s.id, { onSuccess: () => { if (scenarioId === s.id) setScenarioId(null); toast('Scenario deleted'); } })}><Icon name="trash" size={15} /></button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ---------- Results ---------- */}
        <div className="stack">
          <div className="grid grid-kpi">
            <Stat label={`Balance in ${form.years} years`} value={base.finalCents} sub={isEst && low && high ? `Range ${formatMoney(low.finalCents, { compact: true })} – ${formatMoney(high.finalCents, { compact: true })}` : `On ${formatDate(base.points.at(-1)!.date)}`} est={isEst} />
            <Stat label="Money put in" value={putIn} sub={`Start ${formatMoney(inputs.initialCents, { decimals: 0 })} + yours${base.totalEmployerCents ? ' + employer' : ''}`} />
            <Stat label={isEst ? 'Growth' : 'Interest earned'} value={growth} sub={putIn > 0 ? `${((growth / putIn) * 100).toFixed(0)}% on top of what you put in` : ''} est={isEst} />
            <Stat label="First-year interest" value={base.years[0]?.interestCents ?? 0} sub={`${formatMoney(Math.round((base.years[0]?.interestCents ?? 0) / 12), { decimals: 0 })} a month at the start`} />
          </div>
          <ForecastChart accountId={form.accountId} result={result} isEst={isEst} today={today} />
          <BreakdownChart result={result.base} />
          <div className="card" style={{ padding: 0 }}>
            <details>
              <summary style={{ padding: '16px 20px', cursor: 'pointer', fontWeight: 600 }}>Year-by-year table</summary>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Year</th><th className="r">You added</th><th className="r">Employer</th><th className="r">{isEst ? 'Growth' : 'Interest'}</th><th className="r">Withdrawn</th><th className="r">End balance</th></tr></thead>
                  <tbody>
                    {base.years.map((y) => (
                      <tr key={y.year}>
                        <td>{y.year} <span className="small muted">· {formatDate(y.date, 'short')} {y.date.slice(0, 4)}</span></td>
                        <td className="r num">{formatMoney(y.contributionsCents, { decimals: 0 })}</td>
                        <td className="r num">{formatMoney(y.employerCents, { decimals: 0 })}</td>
                        <td className="r num">{formatMoney(y.interestCents, { decimals: 0 })}</td>
                        <td className="r num">{y.withdrawalsCents ? formatMoney(y.withdrawalsCents, { decimals: 0 }) : '—'}</td>
                        <td className="r num"><b>{formatMoney(y.endBalanceCents, { decimals: 0 })}</b></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {isEst
              ? `Market returns are hypothetical. The line assumes a steady ${num(form.rate)}% a year; real returns vary, can be negative, and are not guaranteed. The shaded range shows ${Math.max(0, num(form.rate) - num(form.range))}% to ${num(form.rate) + num(form.range)}%.`
              : 'Savings projections assume today’s APY stays the same, compounded monthly. Banks can change variable rates at any time.'}
            {' '}Taxes and fees are not included.
          </p>
        </div>
      </div>
    </>
  );
}

function Stat({ label, value, sub, est }: { label: string; value: number; sub: string; est?: boolean }) {
  return (
    <div className="card kpi">
      <div className="k-label">{label} {est && <span className="tag est">Estimate</span>}</div>
      <div className="k-value">{formatMoney(value, { decimals: 0 })}</div>
      <div className="k-sub">{sub}</div>
    </div>
  );
}

/** History (solid, from your balance entries) → today → projection (with a range for estimates). */
function ForecastChart({ accountId, result, isEst, today }: {
  accountId: string | null; result: ReturnType<typeof projectRange>; isEst: boolean; today: string;
}) {
  const acct = useAccount(accountId ?? '');
  const history = accountId && acct.data ? acct.data.snapshots : [];
  const data = useMemo(() => {
    const perDay = new Map<string, number>();
    for (const s of [...history].sort(compareSnapshotsDesc)) if (!perDay.has(s.asOf) && s.asOf <= today) perDay.set(s.asOf, s.balanceCents);
    const hist = [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([d, c]) => ({ t: T(d), hist: c / 100 }));
    const proj = result.base.points.map((p, i) => ({
      t: T(p.date),
      base: p.balanceCents / 100,
      band: result.low && result.high ? [result.low.points[i]!.balanceCents / 100, result.high.points[i]!.balanceCents / 100] : undefined,
      putIn: (p.contributedCents + p.employerCents) / 100,
      ...(i === 0 && hist.length ? { hist: p.balanceCents / 100 } : {}),
    }));
    return [...hist.filter((h) => h.t < T(today)), ...proj];
  }, [history, result, today]);
  const hasHistory = data.some((d) => 'hist' in d && d.t < T(today));

  return (
    <div className="card">
      <div className="card-head">
        <div><h2>{hasHistory ? 'Your history and projection' : 'Projection'}</h2><span className="small muted">Hover for any date</span></div>
        <div className="chart-legend">
          {hasHistory && <span><i style={{ background: 'var(--ink)' }} />Actual</span>}
          <span><i style={{ background: 'var(--accent)' }} />{isEst ? 'Projected (average)' : 'Projected'}</span>
          {isEst && <span><i style={{ background: 'var(--accent)', opacity: 0.25, height: 8 }} />Range</span>}
          <span><i style={{ background: 'repeating-linear-gradient(90deg, var(--ink-3) 0 4px, transparent 4px 7px)' }} />Money put in</span>
        </div>
      </div>
      <div className="chart" style={{ height: 320 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 16, right: 12, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={axisDate} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={50} />
            <YAxis tickFormatter={(v) => formatMoney(v * 100, { compact: true })} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
            <Tooltip cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }} content={({ active, payload }) => {
              const p = active && (payload?.[0]?.payload as { t: number; hist?: number; base?: number; band?: [number, number]; putIn?: number } | undefined);
              if (!p) return null;
              const d = new Date(p.t).toISOString().slice(0, 10);
              return (
                <div className="chart-tip">
                  <div className="t">{formatDate(d)}{p.t > T(today) ? ' · projected' : ''}</div>
                  {p.hist != null && p.base == null && <div>Actual <span className="v">{formatMoney(Math.round(p.hist * 100))}</span></div>}
                  {p.base != null && <div>{p.t > T(today) ? 'Projected' : 'Today'} <span className="v">{formatMoney(Math.round(p.base * 100))}</span></div>}
                  {p.band && <div className="muted">Range <span className="mono">{formatMoney(Math.round(p.band[0] * 100), { decimals: 0 })} – {formatMoney(Math.round(p.band[1] * 100), { decimals: 0 })}</span></div>}
                  {p.putIn != null && <div className="muted">Put in <span className="mono">{formatMoney(Math.round(p.putIn * 100), { decimals: 0 })}</span></div>}
                </div>
              );
            }} />
            <ReferenceLine x={T(today)} stroke="var(--ink-3)" strokeDasharray="4 4" label={{ value: 'Today', position: 'insideTopLeft', fill: 'var(--ink-3)', fontSize: 12 }} />
            {isEst && <Area dataKey="band" stroke="none" fill="var(--accent)" fillOpacity={0.14} isAnimationActive={false} connectNulls />}
            <Line dataKey="putIn" stroke="var(--ink-3)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} connectNulls />
            <Line dataKey="base" stroke="var(--accent)" strokeWidth={2.5} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--panel)' }} isAnimationActive={false} connectNulls />
            {hasHistory && <Line dataKey="hist" type="stepAfter" stroke="var(--ink)" strokeWidth={2.5} dot={false} activeDot={{ r: 5 }} isAnimationActive={false} connectNulls />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/** Stacked: what you put in vs what the money earned. */
function BreakdownChart({ result }: { result: ReturnType<typeof projectRange>['base'] }) {
  const data = result.points.filter((p) => p.month % 3 === 0).map((p) => ({
    t: T(p.date),
    you: Math.max(0, p.contributedCents) / 100,
    employer: p.employerCents / 100,
    growth: Math.max(0, p.balanceCents - Math.max(0, p.contributedCents) - p.employerCents) / 100,
  }));
  const hasEmployer = result.totalEmployerCents > 0;
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Contributions vs growth</h2><span className="small muted">How much of the balance is money you put in, and how much it earned</span></div>
        <div className="chart-legend">
          <span><i style={{ background: 'var(--s-cash)', height: 8 }} />You put in</span>
          {hasEmployer && <span><i style={{ background: 'var(--s-retirement)', height: 8 }} />Employer</span>}
          <span><i style={{ background: 'var(--s-investment)', height: 8 }} />Growth</span>
        </div>
      </div>
      <div className="chart chart-sm">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={axisDate} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={50} />
            <YAxis tickFormatter={(v) => formatMoney(v * 100, { compact: true })} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
            <Tooltip content={({ active, payload }) => {
              const p = active && (payload?.[0]?.payload as { t: number; you: number; employer: number; growth: number } | undefined);
              if (!p) return null;
              return (
                <div className="chart-tip">
                  <div className="t">{formatDate(new Date(p.t).toISOString().slice(0, 10))}</div>
                  <div>You put in <span className="v">{formatMoney(Math.round(p.you * 100), { decimals: 0 })}</span></div>
                  {hasEmployer && <div>Employer <span className="v">{formatMoney(Math.round(p.employer * 100), { decimals: 0 })}</span></div>}
                  <div>Growth <span className="v">{formatMoney(Math.round(p.growth * 100), { decimals: 0 })}</span></div>
                </div>
              );
            }} />
            <Area dataKey="you" stackId="1" stroke="var(--panel)" strokeWidth={2} fill="var(--s-cash)" fillOpacity={0.9} isAnimationActive={false} />
            {hasEmployer && <Area dataKey="employer" stackId="1" stroke="var(--panel)" strokeWidth={2} fill="var(--s-retirement)" fillOpacity={0.9} isAnimationActive={false} />}
            <Area dataKey="growth" stackId="1" stroke="var(--panel)" strokeWidth={2} fill="var(--s-investment)" fillOpacity={0.9} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
