import { useEffect, useRef, useState } from 'react';
import { formatMoney } from '@pfa/core';

const HEIGHT = 290;

export interface WaterfallStep {
  key: string;
  label: string;
  icon: string;
  /** Positive for the starting amount, negative for money going out. */
  cents: number;
  color: string;
  /** Biggest items inside this step, for the tooltip. */
  detail?: { name: string; cents: number }[];
}

/**
 * A step chart: start with income, step down through each kind of spending, and land on what's left.
 * Each bar floats from where the previous one ended, so the drop shows exactly where money went.
 */
export function Waterfall({ steps, endLabel, endIcon }: { steps: WaterfallStep[]; endLabel: string; endIcon: string }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    // Only the width is measured; the height is fixed so the chart can't feed back into its own size.
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Running totals: each bar spans [from, to].
  let run = 0;
  const bars = steps.map((s) => {
    const from = run;
    run += s.cents;
    return { ...s, from, to: run, end: false };
  });
  const left = run;
  bars.push({ key: 'end', label: endLabel, icon: endIcon, cents: left, color: left >= 0 ? 'var(--good)' : 'var(--bad)', from: 0, to: left, end: true, detail: undefined });

  const max = Math.max(...bars.map((b) => Math.max(b.from, b.to)), 1);
  const min = Math.min(0, ...bars.map((b) => Math.min(b.from, b.to)));
  const pad = { top: 28, right: 8, bottom: 46, left: 52 };
  const W = width, H = HEIGHT;
  const plotH = H - pad.top - pad.bottom;
  const y = (c: number) => pad.top + ((max - c) / (max - min)) * plotH;
  const slot = (W - pad.left - pad.right) / bars.length;
  const bw = Math.min(64, slot * 0.58);
  const x = (i: number) => pad.left + slot * i + (slot - bw) / 2;
  const ticks = niceTicks(min, max, 4);
  const narrow = slot < 74;

  return (
    <div ref={wrap} className="waterfall" onMouseLeave={() => setHover(null)}>
      <svg width={W} height={H} role="img" aria-label={`Income ${formatMoney(steps[0]?.cents ?? 0)}, ${steps.slice(1).map((s) => `${s.label} ${formatMoney(-s.cents)}`).join(', ')}, ${endLabel} ${formatMoney(left)}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={pad.left} x2={W - pad.right} y1={y(t)} y2={y(t)} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : '2 4'} />
            <text x={pad.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle" fontSize={12} fill="var(--ink-3)">{formatMoney(t, { compact: true, decimals: 0 })}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const top = y(Math.max(b.from, b.to));
          const h = Math.max(2, Math.abs(y(b.from) - y(b.to)));
          const next = bars[i + 1];
          const amount = b.end ? formatMoney(b.cents, { decimals: 0, sign: true }) : i === 0 ? formatMoney(b.cents, { decimals: 0 }) : `−${formatMoney(-b.cents, { decimals: 0 })}`;
          return (
            <g key={b.key} onMouseEnter={() => setHover(i)} style={{ cursor: 'default' }}>
              <rect x={pad.left + slot * i} y={pad.top - 20} width={slot} height={plotH + 20} fill={hover === i ? 'var(--panel-2)' : 'transparent'} rx={8} />
              <rect x={x(i)} y={top} width={bw} height={h} rx={5} fill={b.color} opacity={b.end ? 1 : 0.92} />
              {next && !b.end && (
                <line x1={x(i) + bw} x2={x(i + 1)} y1={y(b.to)} y2={y(b.to)} stroke="var(--ink-3)" strokeDasharray="3 3" strokeOpacity={0.6} />
              )}
              <text x={x(i) + bw / 2} y={b.end && b.cents < 0 ? y(b.to) + 16 : top - 8} textAnchor="middle" fontSize={narrow ? 11.5 : 13} fontWeight={600}
                fill={b.end ? (b.cents >= 0 ? 'var(--good)' : 'var(--bad)') : 'var(--ink)'} style={{ fontFamily: 'var(--mono)' }}>
                {amount}
              </text>
              <text x={x(i) + bw / 2} y={H - pad.bottom + 20} textAnchor="middle" fontSize={16}>{b.icon}</text>
              <text x={x(i) + bw / 2} y={H - pad.bottom + 38} textAnchor="middle" fontSize={narrow ? 11 : 12.5} fill="var(--ink-2)" fontWeight={b.end ? 600 : 400}>{b.label}</text>
            </g>
          );
        })}
      </svg>
      {hover != null && bars[hover] && (
        <div className="chart-tip waterfall-tip" style={hover < bars.length / 2 ? { right: 8, top: 4 } : { left: pad.left + 4, top: 4 }}>
          <div className="t">{bars[hover]!.icon} {bars[hover]!.label}</div>
          <div className="v">{formatMoney(Math.abs(bars[hover]!.cents))}</div>
          {bars[hover]!.detail?.slice(0, 4).map((d) => (
            <div key={d.name} className="tip-row">{d.name}<b>{formatMoney(d.cents, { decimals: 0 })}</b></div>
          ))}
          {hover === bars.length - 1 && <div className="small muted" style={{ marginTop: 4 }}>{left >= 0 ? 'Income left after bills and spending.' : 'You spent more than you earned.'}</div>}
        </div>
      )}
    </div>
  );
}

function niceTicks(min: number, max: number, count: number): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v));
  if (!out.includes(0)) out.push(0);
  return out.sort((a, b) => a - b);
}
