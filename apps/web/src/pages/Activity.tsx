import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addMonths, formatDate, formatMoney, monthBounds, todayISO, type ActivityDTO, type SetClearInput } from '@pfa/core';
import { api } from '../lib/api';
import { useAccountRows, useActivity, useCategories, useWrite, type AccountRow } from '../lib/data';
import { ConfirmDialog } from '../components/Dialog';
import { AccountGlyph, CategoryGlyph, Glyph } from '../components/Glyph';
import { Icon } from '../components/Icon';
import { Loading } from '../components/States';
import { useAddTransaction } from '../components/TransactionDialog';
import { useToast } from '../components/Toast';
import { PendingLine } from '../components/Pending';

type Filter = 'all' | 'spending' | 'in' | 'moves' | 'bills';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'spending', label: '💸 Spending' }, { key: 'bills', label: '🧾 Bills' },
  { key: 'in', label: '💰 Money in' }, { key: 'moves', label: '🔁 Transfers & payments' },
];
const KIND_ICON: Record<string, string> = { paycheck: '💼', income: '🎁', refund: '↩️', transfer: '🔁', card_payment: '💳', loan_payment: '🏦' };

/** Every purchase, bill, paycheck, transfer and payment across all accounts. */
export function Activity() {
  const [params, setParams] = useSearchParams();
  const accountId = params.get('account') ?? '';
  const today = todayISO();
  const [month, setMonth] = useState(monthBounds(today).start);
  const { start, end } = monthBounds(month);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const act = useActivity({ from: start, to: end, accountId: accountId || undefined });
  const { rows } = useAccountRows();
  const cats = useCategories();
  const addTxn = useAddTransaction();
  const toast = useToast();
  const [del, setDel] = useState<Row | null>(null);
  const remove = useWrite(async (r: Row) => {
    for (const x of r.parts ?? [r]) await (x.kind === 'expense' ? api.deleteExpense(x.id) : api.deleteLedger(x.id));
  });

  const acct = new Map((rows ?? []).map((a) => [a.id, a]));
  const cat = new Map((cats.data ?? []).map((c) => [c.id, c]));
  const focus = accountId ? acct.get(accountId) : undefined;

  /** Signed from the point of view of your money: spending negative, money in positive, transfers neutral (or signed for the account you filtered to). */
  const signed = (r: ActivityDTO) => {
    if (focus) {
      const out = r.fromAccountId === focus.id;
      return out ? -r.amountCents : r.amountCents;
    }
    if (r.kind === 'expense' || r.kind === 'bill') return -r.amountCents;
    if (r.kind === 'paycheck' || r.kind === 'income' || r.kind === 'refund') return r.amountCents;
    return 0;
  };

  const shown = useMemo(() => (act.data ?? []).filter((r) => {
    if (filter === 'spending' && r.kind !== 'expense') return false;
    if (filter === 'bills' && r.kind !== 'bill') return false;
    if (filter === 'in' && !['paycheck', 'income', 'refund'].includes(r.kind)) return false;
    if (filter === 'moves' && !['transfer', 'card_payment', 'loan_payment'].includes(r.kind)) return false;
    if (q.trim()) {
      const hay = `${r.description ?? ''} ${r.note ?? ''} ${r.categoryId ? cat.get(r.categoryId)?.name ?? '' : ''} ${acct.get(r.fromAccountId ?? '')?.name ?? ''} ${acct.get(r.toAccountId ?? '')?.name ?? ''}`.toLowerCase();
      if (!hay.includes(q.trim().toLowerCase())) return false;
    }
    return true;
  }), [act.data, filter, q, cat, acct]);

  const clear = useWrite((b: SetClearInput) => api.setClear(b));
  const markCleared = (row: Row) => { for (const r of row.parts ?? [row]) markOne(r); };
  const markOne = (r: ActivityDTO) => {
    const sides: ('out' | 'in')[] = r.kind === 'expense' ? ['out']
      : accountId ? [r.fromAccountId === accountId ? 'out' : 'in']
      : [...(r.fromAccountId ? ['out' as const] : []), ...(r.toAccountId ? ['in' as const] : [])];
    Promise.all(sides.map((side) => clear.mutateAsync({ source: r.kind === 'expense' ? 'expense' : 'ledger', id: r.id, side, mode: 'cleared' })))
      .then(() => toast('Marked cleared'), (e: Error) => toast(e.message));
  };

  const totals = useMemo(() => {
    let spent = 0, inn = 0;
    for (const r of act.data ?? []) {
      if (r.kind === 'expense' || r.kind === 'bill') spent += r.amountCents;
      if (r.kind === 'paycheck' || r.kind === 'income' || r.kind === 'refund') inn += r.amountCents;
    }
    return { spent, inn };
  }, [act.data]);

  const days = useMemo(() => {
    // One bill split across several loans posts one entry per loan; show it as the single payment it was
    // (unless you're looking at one of those loans).
    const merged: Row[] = [];
    const groups = new Map<string, Row>();
    for (const r of shown) {
      const splitKey = r.kind === 'bill' && r.source === 'auto' && r.toAccountId && !(focus && focus.id === r.toAccountId)
        ? `${r.description}|${r.fromAccountId}|${r.occurredOn}` : null;
      const g = splitKey ? groups.get(splitKey) : undefined;
      if (g) { g.parts = [...(g.parts ?? [g]), r]; g.amountCents += r.amountCents; continue; }
      const copy: Row = { ...r };
      merged.push(copy);
      if (splitKey) groups.set(splitKey, copy);
    }
    for (const g of groups.values()) if (g.parts) g.pending = g.parts.some((x) => x.pending);
    const m = new Map<string, Row[]>();
    for (const r of merged) m.set(r.occurredOn, [...(m.get(r.occurredOn) ?? []), r]);
    return [...m.entries()];
  }, [shown, focus]);

  return (
    <>
      <div className="page-head">
        <div><h1>Transactions</h1><p>Everything that moved money, across all your accounts.</p></div>
        <button className="primary" onClick={() => addTxn(focus ? { mode: focus.type.class === 'liability' ? 'pay' : 'spent', accountId: focus.type.class === 'liability' ? undefined : focus.id, toAccountId: focus.type.class === 'liability' ? focus.id : undefined } : undefined)}>
          <Icon name="plus" size={16} /> Add transaction
        </button>
      </div>

      <div className="card act-toolbar">
        <div className="row" style={{ gap: 6 }}>
          <button className="icon ghost" aria-label="Previous month" onClick={() => setMonth(addMonths(start, -1))}><Icon name="back" size={16} /></button>
          <strong style={{ minWidth: 130, textAlign: 'center' }}>{new Date(`${start}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</strong>
          <button className="icon ghost" aria-label="Next month" disabled={start >= monthBounds(today).start} onClick={() => setMonth(addMonths(start, 1))} style={{ transform: 'scaleX(-1)' }}><Icon name="back" size={16} /></button>
        </div>
        <select value={accountId} onChange={(e) => setParams(e.target.value ? { account: e.target.value } : {})} aria-label="Account">
          <option value="">All accounts</option>
          {(rows ?? []).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <input type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search transactions" />
        <div className="act-totals">
          <span>Spent <b className="gain-neg">{formatMoney(totals.spent, { decimals: 0 })}</b></span>
          <span>In <b className="gain-pos">{formatMoney(totals.inn, { decimals: 0 })}</b></span>
        </div>
      </div>
      <div className="seg act-filters" role="group" aria-label="Show">
        {FILTERS.map((f) => <button key={f.key} className={filter === f.key ? 'on' : ''} onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}>{f.label}</button>)}
      </div>

      {focus && <AccountBanner a={focus} />}

      {act.isLoading ? <Loading /> : days.length === 0 ? (
        <div className="card empty">
          <div style={{ fontSize: 36 }}>🧾</div>
          <p>Nothing here for this month{filter !== 'all' || q ? ' with these filters' : ''}.</p>
          <button className="primary" onClick={() => addTxn()}><Icon name="plus" size={16} /> Add transaction</button>
        </div>
      ) : (
        <div className="card act-list" style={{ padding: 0 }}>
          {days.map(([day, list]) => {
            const net = list.reduce((t, r) => t + signed(r), 0);
            return (
              <section key={day}>
                <div className="act-day">
                  <span>{day === today ? 'Today' : new Date(`${day}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}</span>
                  {net !== 0 && <span className={`num ${net < 0 ? 'muted' : 'gain-pos'}`}>{net > 0 ? '+' : '−'}{formatMoney(Math.abs(net))}</span>}
                </div>
                {list.map((r) => <Row key={r.id} r={r} acct={acct} cat={cat} signed={signed(r)} onDelete={() => setDel(r)} onCleared={() => markCleared(r)} />)}
              </section>
            );
          })}
        </div>
      )}

      <ConfirmDialog open={!!del} title="Delete this transaction?" onClose={() => setDel(null)} busy={remove.isPending}
        message={del ? <>The {formatMoney(del.amountCents)} {del.kind === 'expense' ? 'purchase' : 'entry'} on {formatDate(del.occurredOn)} will be removed, and any account balances it changed go back.</> : null}
        onConfirm={() => del && remove.mutate(del, { onSuccess: () => { setDel(null); toast('Deleted'); } })} />
    </>
  );
}

/** An activity entry, or a bill split across several loans shown as one row (`parts`). */
type Row = ActivityDTO & { parts?: ActivityDTO[] };

function Row({ r, acct, cat, signed, onDelete, onCleared }: {
  r: Row; acct: Map<string, AccountRow>; cat: Map<string, { id: string; name: string; group: 'fixed' | 'variable' | 'debt' | 'savings' | 'investing'; icon: string | null }>; signed: number; onDelete: () => void; onCleared: () => void;
}) {
  const from = r.fromAccountId ? acct.get(r.fromAccountId) : undefined;
  const to = r.toAccountId ? acct.get(r.toAccountId) : undefined;
  const c = r.categoryId ? cat.get(r.categoryId) : undefined;
  // Older entries kept their description in the note.
  const title = r.description || r.note || c?.name || (r.kind === 'expense' ? 'Purchase' : r.kind);
  const noteShown = !!r.note && title !== r.note;
  const sub: string[] = [];
  if (r.kind === 'expense' || r.kind === 'bill') {
    if (c && (r.description || r.note)) sub.push(c.name);
    sub.push(from ? from.name : 'Cash / not tracked');
    if (r.parts) sub.push(`split across ${r.parts.length} loans`);
    else if (to) sub.push(`→ ${to.name}`);
  }
  else if (r.kind === 'transfer') sub.push('Transfer between your accounts');
  else if (r.kind === 'card_payment' || r.kind === 'loan_payment') sub.push(`from ${from?.name ?? 'outside'}`);
  else sub.push(`into ${to?.name ?? '—'}`);
  return (
    <div className="act-row">
      {c && (r.kind === 'expense' || r.kind === 'bill') ? <CategoryGlyph category={c} size={38} /> : <Glyph icon={KIND_ICON[r.kind] ?? '🧾'} tint={signed > 0 ? 'var(--good)' : 'var(--accent)'} size={38} />}
      <div className="act-main">
        <div className="act-title">{title}{(r.kind === 'paycheck' || r.kind === 'income') ? <span className="tag good" title="Entered on Income & Bills">from Income</span>
          : r.source === 'auto' && <span className="tag" title="Recorded automatically on its date">auto bill</span>}{r.kind === 'card_payment' && <span className="tag good">card payment</span>}
          {r.pending && <button className="tag warn tag-btn" title="Not cleared at the bank yet. Tap once it shows in your bank's app." onClick={onCleared}>⏳ pending · mark cleared</button>}</div>
        <div className="small muted act-sub">
          {(from || to) && <AccountGlyph account={(r.kind === 'paycheck' || r.kind === 'income' ? to : from) ?? to!} size={16} />}
          {sub.join(' · ')}{noteShown ? ` · ${r.note}` : ''}
        </div>
      </div>
      <span className={`num act-amt ${signed > 0 ? 'gain-pos' : signed < 0 ? '' : 'muted'}`}>{signed > 0 ? '+' : signed < 0 ? '−' : ''}{formatMoney(r.amountCents)}</span>
      <button className="icon ghost danger act-del" aria-label={`Delete ${title}`} title="Delete" onClick={onDelete}><Icon name="trash" size={15} /></button>
    </div>
  );
}

function AccountBanner({ a }: { a: AccountRow }) {
  const addTxn = useAddTransaction();
  const liab = a.type.class === 'liability';
  return (
    <div className="card act-banner">
      <AccountGlyph account={a} size={44} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <b>{a.name}</b>
        <div className="small muted">{liab ? 'Owed now' : 'Balance now'}: <b className="num" style={{ color: 'var(--ink)' }}>{formatMoney(a.balanceCents)}</b>{a.balanceAsOf ? ` · last checked against the bank ${formatDate(a.balanceAsOf, 'short')}` : ''}</div>
        <PendingLine a={a} />
      </div>
      {liab ? <button className="primary" onClick={() => addTxn({ mode: 'pay', toAccountId: a.id })}>💳 Pay {a.type.key === 'credit_card' ? 'card' : 'loan'}</button>
        : <button onClick={() => addTxn({ mode: 'transfer', accountId: a.id })}>🔁 Transfer</button>}
    </div>
  );
}
