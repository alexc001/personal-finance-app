import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { sankey, sankeyLeft, type SankeyLink, type SankeyNode } from 'd3-sankey';
import { formatMoney, type BudgetGroup } from '@pfa/core';
import type { FlowLink, FlowNode } from '../lib/flow';

type N = SankeyNode<FlowNode, FlowLink>;
type L = SankeyLink<FlowNode, FlowLink>;

export const GROUP_COLOR: Record<BudgetGroup, string> = {
  fixed: 'var(--s-cash)', debt: 'var(--s-debt)', savings: 'var(--s-retirement)', investing: 'var(--s-investment)', variable: 'var(--s-other)',
};
const INCOME_COLORS = ['var(--accent)', '#6a4ce2', '#00b894', '#ee7fac'];

function colorOf(n: FlowNode, i = 0): string {
  if (n.kind === 'income') return INCOME_COLORS[i % INCOME_COLORS.length]!;
  if (n.kind === 'pool') return 'var(--accent)';
  if (n.kind === 'left') return 'var(--good)';
  if (n.kind === 'deficit') return 'var(--bad)';
  return n.group ? GROUP_COLOR[n.group] : 'var(--ink-3)';
}

/** Sankey diagram: money flowing from income to where it goes. Hover a band or a bar for details. */
const MIN_WIDTH = 680;

export function BudgetFlow({ nodes, links, compact = false }: { nodes: FlowNode[]; links: FlowLink[]; compact?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(900);
  const [hover, setHover] = useState<{ x: number; y: number; text: string; sub: string } | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const uid = useId().replace(/:/g, '');

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    ro.observe(el);
    setAvail(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // On phones the diagram keeps a readable minimum width and scrolls sideways instead of squashing.
  const width = Math.max(avail || 900, MIN_WIDTH);
  const leaves = nodes.filter((n) => !links.some((l) => l.source === n.id)).length + 1;
  // Tall enough that every label at the end of the flow gets its own row.
  const height = compact ? Math.max(280, leaves * 30) : Math.max(420, leaves * 40);
  const narrow = width < 640;
  const margin = { left: narrow ? 8 : 175, right: narrow ? 8 : 175, top: 10, bottom: 10 };

  // One paycheck feeding "Take-home" is the same money twice (a solid block). Show it once.
  const flow = useMemo(() => {
    const incomes = nodes.filter((n) => n.kind === 'income');
    const pool = nodes.find((n) => n.kind === 'pool');
    if (incomes.length !== 1 || !pool) return { nodes, links };
    const inc = incomes[0]!;
    if (links.some((l) => l.source === inc.id && l.target !== pool.id)) return { nodes, links };
    return {
      nodes: nodes.filter((n) => n.id !== inc.id).map((n) => (n.id === pool.id ? { ...n, name: inc.name, icon: inc.icon ?? n.icon } : n)),
      links: links.filter((l) => l.source !== inc.id),
    };
  }, [nodes, links]);

  const graph = useMemo(() => {
    const { nodes, links } = flow;
    if (!nodes.length || !links.length) return null;
    const incomeIdx = new Map(nodes.filter((n) => n.kind === 'income').map((n, i) => [n.id, i]));
    const gen = sankey<FlowNode, FlowLink>()
      .nodeId((d) => d.id)
      .nodeAlign(sankeyLeft)
      .nodeWidth(8)
      .nodePadding(compact ? 14 : 22)
      .nodeSort(null)
      .extent([[margin.left, margin.top], [width - margin.right, height - margin.bottom]]);
    const g = gen({ nodes: nodes.map((n) => ({ ...n })), links: links.map((l) => ({ ...l, value: l.cents })) as never });
    return { ...g, incomeIdx };
  }, [flow, width, height, compact, margin.left, margin.right, margin.top, margin.bottom]);

  if (!graph) return <div ref={wrap} className="empty small">Add income and a budget to see where your money flows.</div>;
  const scrolls = width > avail + 1;
  const isRelated = (l: L) => !focus || (l.source as N).id === focus || (l.target as N).id === focus;
  const maxDepth = Math.max(...graph.nodes.map((n) => n.depth ?? 0));
  const labels = layoutLabels(graph.nodes as N[], maxDepth, height, compact, narrow);

  return (
    <div ref={wrap} className={scrolls ? 'flow-scroll' : undefined} style={{ position: 'relative', width: '100%' }} onMouseLeave={() => { setHover(null); setFocus(null); }}>
      {scrolls && <div className="small muted flow-hint">Swipe sideways to see the whole flow →</div>}
      <svg width={width} height={height} role="img" aria-label="Budget flow: where your income goes" style={{ display: 'block', overflow: 'visible' }}>
        <defs>
          {graph.links.map((l, i) => {
            const t = l.target as N;
            const s = l.source as N;
            return (
              <linearGradient key={i} id={`${uid}l${i}`} gradientUnits="userSpaceOnUse" x1={s.x1 ?? 0} x2={t.x0 ?? 0}>
                <stop offset="0%" style={{ stopColor: colorOf(s, graph.incomeIdx.get(s.id) ?? 0) }} />
                <stop offset="100%" style={{ stopColor: colorOf(t, graph.incomeIdx.get(t.id) ?? 0) }} />
              </linearGradient>
            );
          })}
          <filter id={`${uid}glow`} x="-50%" y="-10%" width="200%" height="120%"><feGaussianBlur stdDeviation="3" /></filter>
        </defs>
        <g>
          {graph.links.map((l, i) => {
            const t = l.target as N;
            const s = l.source as N;
            return (
              <path key={i} d={ribbon(l)} fill={`url(#${uid}l${i})`}
                fillOpacity={isRelated(l) ? (focus ? 0.62 : 0.42) : 0.08} style={{ transition: 'fill-opacity .2s', cursor: 'default', mixBlendMode: 'normal' }}
                onMouseMove={(e) => {
                  const r = wrap.current!.getBoundingClientRect();
                  setHover({ x: e.clientX - r.left, y: e.clientY - r.top, text: `${s.name} → ${t.name}`, sub: `${formatMoney(l.cents)} a month` });
                }}
                onMouseLeave={() => setHover(null)} />
            );
          })}
        </g>
        {graph.nodes.map((n) => {
          const x0 = n.x0 ?? 0, x1 = n.x1 ?? 0, y0 = n.y0 ?? 0, y1 = n.y1 ?? 0;
          const color = colorOf(n, graph.incomeIdx.get(n.id) ?? 0);
          const lab = labels.get(n.id);
          const fs = compact ? 13 : 14.5;
          const strong = n.kind === 'pool' || n.kind === 'group';
          return (
            <g key={n.id} onMouseEnter={() => setFocus(n.id)} onMouseLeave={() => setFocus(null)}>
              <rect x={x0 - 1} y={y0} width={x1 - x0 + 2} height={Math.max(2, y1 - y0)} fill={color} rx={5} opacity={0.5} filter={`url(#${uid}glow)`} />
              <rect x={x0} y={y0} width={x1 - x0} height={Math.max(2, y1 - y0)} fill={color} rx={4}>
                <title>{`${n.name}: ${formatMoney(n.cents)} a month`}</title>
              </rect>
              {lab && (
                <>
                  {lab.moved && (
                    <path d={`M${lab.anchor === 'start' ? x1 + 1 : x0 - 1},${(y0 + y1) / 2} L${lab.anchor === 'start' ? lab.x - 3 : lab.x + 3},${lab.y}`}
                      stroke="var(--ink-3)" strokeOpacity={0.5} strokeWidth={1} fill="none" />
                  )}
                  {(n.sourceLinks?.length ?? 0) > 0 && (n.depth ?? 0) > 0 && (() => {
                    // Labels in the middle sit on top of the bands: give them a solid backing so they stay readable.
                    const nameW = textWidth(`${n.icon ? `${n.icon} ` : ''}${n.name}`, fs, strong ? 600 : 500);
                    const amtW = textWidth(formatMoney(n.cents, { decimals: 0 }), fs - 1, 400, true);
                    const w = (lab.two ? Math.max(nameW, amtW) : nameW + 6 + amtW) + 14;
                    const h = lab.two ? fs * 2.6 + 6 : fs + 12;
                    return <rect x={lab.anchor === 'start' ? lab.x - 7 : lab.x - w + 7} y={lab.y - h / 2} width={w} height={h} rx={7}
                      fill="var(--panel)" fillOpacity={0.9} stroke="var(--line)" strokeOpacity={0.7} />;
                  })()}
                  <text x={lab.x} y={lab.y} textAnchor={lab.anchor} dominantBaseline="middle"
                    style={{ fontSize: fs, fill: 'var(--ink)', paintOrder: 'stroke', stroke: 'var(--panel)', strokeWidth: 4, strokeLinejoin: 'round' }}>
                    {lab.two ? (
                      <>
                        <tspan x={lab.x} dy="-0.6em" fontWeight={strong ? 600 : 500}>{n.icon ? `${n.icon} ` : ''}{n.name}</tspan>
                        <tspan x={lab.x} dy="1.3em" style={{ fontFamily: 'var(--mono)', fill: 'var(--ink-2)', fontSize: fs - 1 }}>{formatMoney(n.cents, { decimals: 0 })}</tspan>
                      </>
                    ) : (
                      <>
                        <tspan fontWeight={strong ? 600 : 400}>{n.icon ? `${n.icon} ` : ''}{n.name}</tspan>
                        <tspan dx="6" style={{ fontFamily: 'var(--mono)', fill: 'var(--ink-2)', fontSize: fs - 1 }}>{formatMoney(n.cents, { decimals: 0 })}</tspan>
                      </>
                    )}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>
      {hover && (
        <div className="chart-tip" style={{ position: 'absolute', left: Math.min(hover.x + 12, width - 220), top: hover.y + 12, pointerEvents: 'none', zIndex: 5 }}>
          <div className="t">{hover.text}</div><span className="v">{hover.sub}</span>
        </div>
      )}
    </div>
  );
}

/**
 * A link drawn as a filled ribbon with long, soft S-curves (rather than a thick stroke), so bands
 * flow into each other instead of reading as boxes.
 */
function ribbon(l: L): string {
  const s = l.source as N, t = l.target as N;
  const x0 = s.x1 ?? 0, x1 = t.x0 ?? 0;
  const w = Math.max(1.5, l.width ?? 1) / 2;
  const a0 = (l.y0 ?? 0) - w, b0 = (l.y0 ?? 0) + w, a1 = (l.y1 ?? 0) - w, b1 = (l.y1 ?? 0) + w;
  const c = (x1 - x0) * 0.55;
  return `M${x0},${a0} C${x0 + c},${a0} ${x1 - c},${a1} ${x1},${a1} L${x1},${b1} C${x1 - c},${b1} ${x0 + c},${b0} ${x0},${b0} Z`;
}

interface Label { x: number; y: number; anchor: 'start' | 'end'; two: boolean; moved: boolean }

/**
 * Places every node's label beside it, then nudges labels in the same column apart so none overlap.
 * Labels that had to move get a thin leader line back to their bar.
 */
function layoutLabels(nodes: N[], maxDepth: number, height: number, compact: boolean, narrow: boolean): Map<string, Label> {
  const out = new Map<string, Label>();
  const columns = new Map<string, { id: string; want: number; h: number; x: number; anchor: 'start' | 'end'; two: boolean }[]>();
  const line = compact ? 17 : 19;
  for (const n of nodes) {
    const x0 = n.x0 ?? 0, x1 = n.x1 ?? 0, y0 = n.y0 ?? 0, y1 = n.y1 ?? 0;
    const first = (n.depth ?? 0) === 0;
    const last = (n.depth ?? 0) === maxDepth || !n.sourceLinks?.length;
    if (narrow && !first && !last) continue;
    const anchor: 'start' | 'end' = first ? 'end' : 'start';
    const x = first ? x0 - 8 : x1 + 8;
    // Middle labels always stack name over amount, so they stay narrow and clear of the next column.
    const two = (!first && !last) || y1 - y0 > line * 2 + 2;
    const key = `${Math.round(x)}|${anchor}`;
    const list = columns.get(key) ?? [];
    list.push({ id: n.id, want: (y0 + y1) / 2, h: two ? line * 2 + 2 : line + 3, x, anchor, two });
    columns.set(key, list);
  }
  for (const list of columns.values()) {
    list.sort((a, b) => a.want - b.want);
    const ys = list.map((l) => l.want);
    // Push down anything that would overlap the label above it…
    for (let i = 1; i < list.length; i++) {
      const min = ys[i - 1]! + (list[i - 1]!.h + list[i]!.h) / 2;
      if (ys[i]! < min) ys[i] = min;
    }
    // …then, if that ran off the bottom, push the stack back up.
    const bottom = height - 4;
    for (let i = list.length - 1; i >= 0; i--) {
      const max = i === list.length - 1 ? bottom - list[i]!.h / 2 : ys[i + 1]! - (list[i]!.h + list[i + 1]!.h) / 2;
      if (ys[i]! > max) ys[i] = max;
    }
    list.forEach((l, i) => out.set(l.id, { x: l.x, y: ys[i]!, anchor: l.anchor, two: l.two, moved: Math.abs(ys[i]! - l.want) > 3 }));
  }
  return out;
}

let measureCtx: CanvasRenderingContext2D | null = null;
/** Width of a label in pixels, so its backing fits the text exactly. */
function textWidth(text: string, size: number, weight: number, mono = false): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * size * 0.6;
  const family = getComputedStyle(document.documentElement).getPropertyValue(mono ? '--mono' : '--sans').trim() || 'sans-serif';
  measureCtx.font = `${weight} ${size}px ${family}`;
  return measureCtx.measureText(text).width;
}
