import { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { addMonths, formatDate, formatMoney, todayISO, type NetWorthPoint } from '@pfa/core';

const RANGES = [
  { k: '3M', months: 3 },
  { k: '6M', months: 6 },
  { k: '1Y', months: 12 },
  { k: 'All', months: null },
] as const;

export function NetWorthChart({ points }: { points: NetWorthPoint[] }) {
  const [range, setRange] = useState<(typeof RANGES)[number]['k']>('All');
  const data = useMemo(() => {
    const r = RANGES.find((x) => x.k === range)!;
    const from = r.months ? addMonths(todayISO(), -r.months) : '';
    return points.filter((p) => p.date >= from).map((p) => ({ ...p, nw: p.netWorthCents / 100 }));
  }, [points, range]);

  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h2>Net worth over time</h2>
          <span className="small muted">Built from every balance you've entered</span>
        </div>
        <div className="seg" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.k} className={range === r.k ? 'on' : ''} onClick={() => setRange(r.k)} aria-pressed={range === r.k}>{r.k}</button>
          ))}
        </div>
      </div>
      {data.length < 2 ? (
        <div className="empty small" style={{ padding: '56px 20px' }}>
          Your history starts today. Each time you update balances, a new point is added here.
        </div>
      ) : (
        <div className="chart">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="nwFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="date" tickFormatter={(d) => formatDate(d, 'short')} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={40} />
              <YAxis tickFormatter={(v) => formatMoney(v * 100, { compact: true })} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
              <Tooltip
                cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }}
                content={({ active, payload }) => {
                  const p = active && payload?.[0]?.payload as (NetWorthPoint & { nw: number }) | undefined;
                  if (!p) return null;
                  return (
                    <div className="chart-tip">
                      <div className="t">{formatDate(p.date)}</div>
                      <div>Net worth <span className="v">{formatMoney(p.netWorthCents)}</span></div>
                      <div className="muted">Assets <span className="mono">{formatMoney(p.assetsCents)}</span></div>
                      <div className="muted">Debt <span className="mono">{formatMoney(p.liabilitiesCents)}</span></div>
                    </div>
                  );
                }}
              />
              <Area type="stepAfter" dataKey="nw" stroke="var(--accent)" strokeWidth={2} fill="url(#nwFill)" activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--panel)' }} isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
