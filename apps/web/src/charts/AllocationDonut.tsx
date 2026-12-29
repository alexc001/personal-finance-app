import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { CATEGORY_LABEL, formatMoney, type AccountCategory } from '@pfa/core';
import { CATEGORY_COLOR } from '../lib/format';

export function AllocationDonut({ data }: { data: { category: AccountCategory; cents: number }[] }) {
  const total = data.reduce((t, d) => t + d.cents, 0);
  return (
    <div className="card">
      <div className="card-head">
        <h2>Where your assets are</h2>
      </div>
      {total <= 0 ? (
        <div className="empty small">Add an account with a balance to see your mix.</div>
      ) : (
        <div className="stack" style={{ gap: 20 }}>
          <div style={{ height: 180, width: 180, margin: '0 auto' }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={data} dataKey="cents" nameKey="category" innerRadius="62%" outerRadius="100%" paddingAngle={data.length > 1 ? 2 : 0} stroke="var(--panel)" strokeWidth={2} isAnimationActive={false}>
                  {data.map((d) => <Cell key={d.category} fill={CATEGORY_COLOR[d.category]} />)}
                </Pie>
                <Tooltip content={({ active, payload }) => {
                  const p = active && payload?.[0]?.payload as { category: AccountCategory; cents: number } | undefined;
                  if (!p) return null;
                  return <div className="chart-tip"><div className="t">{CATEGORY_LABEL[p.category]}</div><span className="v">{formatMoney(p.cents)}</span> <span className="muted">· {((p.cents / total) * 100).toFixed(1)}%</span></div>;
                }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="legend-list">
            {data.map((d) => (
              <div className="li" key={d.category}>
                <span className="dot" style={{ background: CATEGORY_COLOR[d.category] }} />
                <span>{CATEGORY_LABEL[d.category]}</span>
                <span className="num">{formatMoney(d.cents, { decimals: 0 })}</span>
                <span className="pct">{((d.cents / total) * 100).toFixed(0)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
