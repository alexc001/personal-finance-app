import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatDate, formatMoney, formatRate, gainBreakdown, todayISO } from '@pfa/core';
import { api } from '../lib/api';
import { needsFeeReview } from '../lib/accountKinds';
import { useAccountRows, useSnapshots, useWrite, type AccountRow } from '../lib/data';
import { Sparkline } from '../charts/Sparkline';
import { CATEGORY_COLOR, relativeAge } from '../lib/format';
import { AccountForm } from '../components/AccountForm';
import { ConfirmDialog } from '../components/Dialog';
import { Empty, ErrorState, Loading } from '../components/States';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { AccountGlyph, InstitutionBadge } from '../components/Glyph';
import { useAddTransaction } from '../components/TransactionDialog';

/** Display groups. Debt is split so a long list of loans doesn't bury the credit cards. */
const GROUPS = [
  { key: 'cash', label: 'Cash', emoji: '💵', color: CATEGORY_COLOR.cash!, match: (r: AccountRow) => r.type.category === 'cash' },
  { key: 'investment', label: 'Investments', emoji: '📈', color: CATEGORY_COLOR.investment!, match: (r: AccountRow) => r.type.category === 'investment' },
  { key: 'retirement', label: 'Retirement', emoji: '🏖️', color: CATEGORY_COLOR.retirement!, match: (r: AccountRow) => r.type.category === 'retirement' },
  { key: 'other', label: 'Other assets', emoji: '💎', color: CATEGORY_COLOR.other_asset!, match: (r: AccountRow) => r.type.category === 'other_asset' },
  { key: 'cards', label: 'Credit cards', emoji: '💳', color: CATEGORY_COLOR.debt!, match: (r: AccountRow) => r.type.key === 'credit_card' },
  { key: 'loans', label: 'Loans', emoji: '🎓', color: CATEGORY_COLOR.debt!, match: (r: AccountRow) => r.type.class === 'liability' && r.type.key !== 'credit_card' },
] as const;
type GroupKey = (typeof GROUPS)[number]['key'];
type Sort = 'order' | 'balance' | 'name' | 'updated';
const COLLAPSE_KEY = 'pfa.accounts.collapsed';

function loadCollapsed(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(COLLAPSE_KEY) ?? '[]') as string[]); } catch { return new Set(); }
}

export function Accounts() {
  const { rows, types, isLoading, error } = useAccountRows();
  const nav = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState<{ account?: AccountRow } | null>(null);
  const [deleting, setDeleting] = useState<AccountRow | null>(null);
  const [filter, setFilter] = useState<GroupKey | 'all'>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>('order');
  const [collapsed, setCollapsed] = useState<Set<string>>(loadCollapsed);
  const dup = useWrite((id: string) => api.duplicateAccount(id));
  const del = useWrite((id: string) => api.deleteAccount(id));
  const snaps = useSnapshots();
  // Last 12 balance entries per account (one per day), for the trend column.
  const trends = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    for (const s of snaps.data ?? []) {
      const days = m.get(s.accountId) ?? new Map<string, number>();
      days.set(s.asOf, s.balanceCents); // ascending order: the latest entry for a day wins
      m.set(s.accountId, days);
    }
    return new Map([...m].map(([id, days]) => [id, [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-12).map(([, v]) => v)]));
  }, [snaps.data]);

  const toggle = (k: string) => {
    const next = new Set(collapsed);
    if (next.has(k)) next.delete(k); else next.add(k);
    setCollapsed(next);
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...next])); } catch { /* fine */ }
  };
  const setAll = (closed: boolean) => {
    const next = new Set(closed ? GROUPS.map((g) => g.key) : []);
    setCollapsed(next);
    try { localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...next])); } catch { /* fine */ }
  };

  const visible = useMemo(() => {
    if (!rows) return [];
    const needle = q.trim().toLowerCase();
    let list = rows.filter((r) => !needle || [r.name, r.institution ?? '', r.type.label].some((x) => x.toLowerCase().includes(needle)));
    if (sort === 'balance') list = [...list].sort((a, b) => b.balanceCents - a.balanceCents);
    if (sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'updated') list = [...list].sort((a, b) => (a.balanceAsOf ?? '').localeCompare(b.balanceAsOf ?? ''));
    return list;
  }, [rows, q, sort]);

  if (error) return <ErrorState error={error} />;
  if (isLoading || !rows || !types) return <Loading />;

  const groups = GROUPS.map((g) => ({ ...g, all: rows.filter(g.match), list: visible.filter(g.match) })).filter((g) => g.all.length);
  const shown = groups.filter((g) => (filter === 'all' || g.key === filter) && g.list.length);
  const searching = q.trim() !== '';
  const assets = rows.filter((r) => r.type.class === 'asset').reduce((t, r) => t + r.balanceCents, 0);
  const debt = rows.filter((r) => r.type.class === 'liability').reduce((t, r) => t + r.balanceCents, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Accounts</h1>
          <p>{rows.length} accounts · {formatMoney(assets, { decimals: 0 })} in assets, {formatMoney(debt, { decimals: 0 })} owed</p>
        </div>
        <div className="row">
          <button onClick={() => setForm({})}><Icon name="plus" /> Add account</button>
          <Link className="btn" to="/setup">Add several</Link>
          <Link className="btn primary" to="/accounts/update"><Icon name="refresh" /> Update balances</Link>
        </div>
      </div>

      {rows.length === 0 ? (
        <Empty title="No accounts yet" action={<div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}><Link className="btn primary" to="/setup"><Icon name="plus" /> Quick setup: add them all at once</Link><button onClick={() => setForm({})}>Add one account</button></div>}>
          There's no limit. Add as many as you have, including loans and credit cards.
        </Empty>
      ) : (
        <div className="stack">
          {/* Totals that double as filters */}
          <div className="chips" role="group" aria-label="Filter by group">
            <button className={`chip ${filter === 'all' ? 'on' : ''}`} onClick={() => setFilter('all')} aria-pressed={filter === 'all'}>
              <span className="c-label">All accounts · {rows.length}</span>
              <span className="c-value">{formatMoney(assets - debt, { decimals: 0 })}</span>
            </button>
            {groups.map((g) => {
              const total = g.all.reduce((t, r) => t + r.balanceCents, 0);
              return (
                <button key={g.key} className={`chip ${filter === g.key ? 'on' : ''}`} onClick={() => setFilter(filter === g.key ? 'all' : g.key)} aria-pressed={filter === g.key}>
                  <span className="c-label"><span className="legend-emoji" aria-hidden>{g.emoji}</span>{g.label} · {g.all.length}</span>
                  <span className="c-value">{formatMoney(total, { decimals: 0 })}</span>
                </button>
              );
            })}
          </div>

          <div className="row">
            <input type="search" placeholder="Search accounts, institutions, types…" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 340 }} aria-label="Search accounts" />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} style={{ width: 'auto' }} aria-label="Sort">
              <option value="order">Sort: default</option>
              <option value="balance">Sort: balance, high to low</option>
              <option value="name">Sort: name</option>
              <option value="updated">Sort: least recently updated</option>
            </select>
            <span className="spacer" />
            <button className="ghost small" onClick={() => setAll(true)}>Collapse all</button>
            <button className="ghost small" onClick={() => setAll(false)}>Expand all</button>
          </div>

          <div className="card" style={{ padding: 0 }}>
            <div className="table-wrap accounts-scroll">
              <table>
                <thead className="sticky">
                  <tr><th>Account</th><th className="hide-sm">Type</th><th className="r hide-sm">Rate</th><th className="hide-sm" style={{ width: 110 }}>Trend</th><th className="r">Balance</th><th className="r hide-sm">Updated</th><th style={{ width: 120 }} /></tr>
                </thead>
                <tbody>
                  {shown.map((g) => {
                    const closed = collapsed.has(g.key) && !searching;
                    const total = g.list.reduce((t, r) => t + r.balanceCents, 0);
                    return (
                      <Group key={g.key} label={`${g.emoji}  ${g.label}`} color={g.color} count={g.list.length} total={total} closed={closed} onToggle={() => toggle(g.key)}>
                        {!closed && g.list.map((r) => (
                          <Row key={r.id} r={r} trend={trends.get(r.id) ?? []} color={g.color} onOpen={() => nav(`/accounts/${r.id}`)} onEdit={() => setForm({ account: r })}
                            onDuplicate={() => dup.mutate(r.id, { onSuccess: (n) => toast(`Created ${n.name}`) })} onDelete={() => setDeleting(r)} />
                        ))}
                      </Group>
                    );
                  })}
                  {shown.length === 0 && <tr><td colSpan={7} className="muted">No accounts match “{q}”.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {form && <AccountForm open onClose={() => setForm(null)} types={types} account={form.account} />}
      <ConfirmDialog
        open={!!deleting}
        title="Delete account?"
        message={<>This permanently deletes <b>{deleting?.name}</b> and its full balance history. This can't be undone.</>}
        busy={del.isPending}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => { toast('Account deleted'); setDeleting(null); } })}
      />
    </>
  );
}

function Group({ label, color, count, total, closed, onToggle, children }: {
  label: string; color: string; count: number; total: number; closed: boolean; onToggle: () => void; children: ReactNode;
}) {
  return (
    <>
      <tr className="group collapsible" onClick={onToggle} aria-expanded={!closed}>
        <td>
          <span className="row" style={{ gap: 8, whiteSpace: 'nowrap' }}>
            <span className={`caret ${closed ? 'closed' : ''}`}>▾</span>
            <span className="dot" style={{ background: color }} />{label}
            <span className="muted" style={{ fontWeight: 400 }}>{count}</span>
          </span>
        </td>
        <td className="hide-sm" colSpan={3} />
        <td className="r num">{formatMoney(total)}</td>
        <td className="hide-sm" />
        <td />
      </tr>
      {children}
    </>
  );
}

function Row({ r, trend, color, onOpen, onEdit, onDuplicate, onDelete }: { r: AccountRow; trend: number[]; color: string; onOpen: () => void; onEdit: () => void; onDuplicate: () => void; onDelete: () => void }) {
  const addTxn = useAddTransaction();
  const age = relativeAge(r.balanceAsOf);
  return (
    <tr className="click" onClick={onOpen}>
      <td>
       <div className="name-cell">
        <AccountGlyph account={r} size={38} />
        <div className="nc-text">
        <div style={{ fontWeight: 500 }}>{r.name}</div>
        <div className="small muted row" style={{ gap: 6 }}>
          {r.institution && <span className="row" style={{ gap: 5 }}><InstitutionBadge name={r.institution} size={16} />{r.institution}</span>}
          {r.promoEndsOn && r.promoEndsOn >= todayISO() && <span className="tag good">{formatRate(r.promoRatePpm, 0)} until {formatDate(r.promoEndsOn, 'short')}</span>}
          {r.payoffTargetOn && <span>· pay off by {formatDate(r.payoffTargetOn, 'short')} {r.payoffTargetOn.slice(0, 4)}</span>}
          {needsFeeReview(r, r.type) && <span className="tag warn">Check fees</span>}
        </div>
        </div>
       </div>
      </td>
      <td className="muted hide-sm">{r.type.label}</td>
      <td className="r num hide-sm">{formatRate(r.ratePpm)}</td>
      <td className="hide-sm">{trend.length > 1 ? <Sparkline values={trend} color={color} className="spark spark-sm" label={`${r.name} balance trend`} /> : <span className="small muted">—</span>}</td>
      <td className="r num">{formatMoney(r.balanceCents)}<SubLine r={r} /></td>
      <td className="r hide-sm"><span className={`tag ${age.tone}`}>{age.text}</span></td>
      <td className="r" onClick={(e) => e.stopPropagation()}>
        <span className="row" style={{ gap: 2, justifyContent: 'flex-end', flexWrap: 'nowrap' }}>
          {r.type.class === 'liability' && r.balanceCents > 0 && (
            <button className="pay-btn" title={`Pay ${r.name}`} aria-label={`Pay ${r.name}`} onClick={() => addTxn({ mode: 'pay', toAccountId: r.id })}>Pay</button>
          )}
          <button className="icon ghost" title="Edit" aria-label={`Edit ${r.name}`} onClick={onEdit}><Icon name="edit" size={16} /></button>
          <button className="icon ghost hide-sm" title="Duplicate" aria-label={`Duplicate ${r.name}`} onClick={onDuplicate}><Icon name="copy" size={16} /></button>
          <button className="icon ghost danger hide-sm" title="Delete" aria-label={`Delete ${r.name}`} onClick={onDelete}><Icon name="trash" size={16} /></button>
        </span>
      </td>
    </tr>
  );
}

/** A one-line extra under the balance: gain for investments, credit used for cards. */
function SubLine({ r }: { r: AccountRow }) {
  if (r.pendingCount) {
    return <div className="sub-line muted" title="Recorded here, not cleared at the bank yet">⏳ bank ≈ {formatMoney(r.balanceCents - r.pendingCents)}</div>;
  }
  if (r.creditLimitCents) {
    const u = r.balanceCents / r.creditLimitCents;
    return <div className={`sub-line ${u >= 0.3 ? 'gain-neg' : 'muted'}`}>{(u * 100).toFixed(0)}% of {formatMoney(r.creditLimitCents, { decimals: 0 })}</div>;
  }
  const g = gainBreakdown(r.balanceCents, r.contributedCents, r.employerContributedCents);
  if (!g) return null;
  return (
    <div className={`sub-line ${g.gainCents < 0 ? 'gain-neg' : 'gain-pos'}`}>
      {formatMoney(g.gainCents, { sign: true, decimals: 0 })}{g.gainPct != null ? ` (${(g.gainPct * 100).toFixed(1)}%)` : ''}
    </div>
  );
}
