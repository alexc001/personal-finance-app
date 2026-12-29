import { useMemo } from 'react';
import { Area, ComposedChart, CartesianGrid, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { compareSnapshotsDesc, formatDate, formatMoney, type SnapshotDTO } from '@pfa/core';

interface Point { date: string; cents: number; inCents: number | null; v: number; basis: number | null }

/**
 * One point per day (the last entry that day wins), stepped so the line holds until the next update.
 * With showBasis, a dashed line shows money put in, so the gap between the two is growth.
 */
export function BalanceChart({ snapshots, color = 'var(--accent)', showBasis = false, valueLabel = 'Balance' }: {
  snapshots: SnapshotDTO[]; color?: string; showBasis?: boolean; valueLabel?: string;
}) {
  const data = useMemo<Point[]>(() => {
    const perDay = new Map<string, SnapshotDTO>();
    for (const s of [...snapshots].sort(compareSnapshotsDesc)) if (!perDay.has(s.asOf)) perDay.set(s.asOf, s);
    return [...perDay.values()]
      .sort((a, b) => a.asOf.localeCompare(b.asOf))
      .map((s) => {
        const inCents = s.contributedCents == null && s.employerContributedCents == null ? null : (s.contributedCents ?? 0) + (s.employerContributedCents ?? 0);
        return { date: s.asOf, cents: s.balanceCents, inCents, v: s.balanceCents / 100, basis: inCents == null ? null : inCents / 100 };
      });
  }, [snapshots]);
  const hasBasis = showBasis && data.some((d) => d.basis != null);

  if (data.length < 2) {
    return <div className="empty small" style={{ padding: '40px 20px' }}>Update this balance over time and its history will chart here.</div>;
  }
  return (
    <>
      {hasBasis && (
        <div className="chart-legend" style={{ marginBottom: 8 }}>
          <span><i style={{ background: color }} />{valueLabel}</span>
          <span><i style={{ background: 'repeating-linear-gradient(90deg, var(--ink-3) 0 4px, transparent 4px 7px)' }} />Money put in</span>
        </div>
      )}
      <div className="chart chart-sm">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="date" tickFormatter={(d) => formatDate(d, 'short')} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} minTickGap={40} />
            <YAxis tickFormatter={(v) => formatMoney(v * 100, { compact: true })} tick={{ fill: 'var(--ink-3)', fontSize: 12 }} axisLine={false} tickLine={false} width={64} domain={['auto', 'auto']} />
            <Tooltip cursor={{ stroke: 'var(--ink-3)', strokeDasharray: '3 3' }} content={({ active, payload }) => {
              const p = active && (payload?.[0]?.payload as Point | undefined);
              if (!p) return null;
              const gain = p.inCents != null ? p.cents - p.inCents : null;
              return (
                <div className="chart-tip">
                  <div className="t">{formatDate(p.date)}</div>
                  <div>{valueLabel} <span className="v">{formatMoney(p.cents)}</span></div>
                  {hasBasis && p.inCents != null && (
                    <>
                      <div className="muted">Put in <span className="mono">{formatMoney(p.inCents)}</span></div>
                      <div className={gain! >= 0 ? 'gain-pos' : 'gain-neg'}>Gain <span className="mono">{formatMoney(gain!, { sign: true })}</span></div>
                    </>
                  )}
                </div>
              );
            }} />
            <Area type="stepAfter" dataKey="v" stroke={color} strokeWidth={2} fill={color} fillOpacity={0.08} activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--panel)' }} isAnimationActive={false} />
            {hasBasis && <Line type="stepAfter" dataKey="basis" stroke="var(--ink-3)" strokeWidth={2} strokeDasharray="5 4" dot={false} activeDot={{ r: 4 }} connectNulls isAnimationActive={false} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
