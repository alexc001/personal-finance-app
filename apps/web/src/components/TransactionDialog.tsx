import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  addDays, cardPaymentPresets, cardTiming, formatDate, formatMoney, guessCategory, monthBounds, todayISO,
  type CategoryDTO, type IncomeDTO, type PendingPaycheckDTO, clearDays,
} from '@pfa/core';
import { api, ApiError } from '../lib/api';
import { useAccountRows, useActivity, useCategories, useExpenses, useIncome, usePendingPaychecks, useRecurring, useWrite, type AccountRow } from '../lib/data';
import { loanPayments } from '../lib/loans';
import { Dialog } from './Dialog';
import { MoneyInput } from './MoneyInput';
import { AccountGlyph, CategoryGlyph, Glyph } from './Glyph';
import { useToast } from './Toast';

/**
 * card / debit / transfer / pay / refund are the Add transaction tabs. 'paid' (a paycheck or other money in)
 * opens from the Income page and the payday prompt only. 'spent' is accepted and becomes card or debit.
 */
export type TxnMode = 'card' | 'debit' | 'transfer' | 'pay' | 'refund' | 'paid' | 'spent';
type Mode = Exclude<TxnMode, 'spent'>;
export interface TxnStart { mode?: TxnMode; accountId?: string; toAccountId?: string; incomeId?: string; payDate?: string; amountCents?: number }

const Ctx = createContext<(start?: TxnStart) => void>(() => {});
/** Opens the Add transaction window from anywhere: `useAddTransaction()({ mode: 'pay', toAccountId })`. */
export const useAddTransaction = () => useContext(Ctx);

export function TransactionProvider({ children }: { children: ReactNode }) {
  const [start, setStart] = useState<TxnStart | null>(null);
  return (
    <Ctx.Provider value={(s) => setStart(s ?? {})}>
      {children}
      {start && <TransactionDialog start={start} onClose={() => setStart(null)} />}
    </Ctx.Provider>
  );
}

const MODES: { key: Mode; icon: string; label: string; hint: string }[] = [
  { key: 'card', icon: '💳', label: 'Credit card', hint: 'Bought it on a card' },
  { key: 'debit', icon: '🏦', label: 'Debit / bank', hint: 'Came out of checking' },
  { key: 'transfer', icon: '🔁', label: 'Transfer', hint: 'Between your accounts' },
  { key: 'pay', icon: '✅', label: 'Pay card / loan', hint: 'Any day, not just the due date' },
  { key: 'refund', icon: '↩️', label: 'Refund', hint: 'Money back from a store' },
];
const isPurchase = (m: Mode) => m === 'card' || m === 'debit';

/** Remembered per browser so the usual account is already picked. */
const remember = (k: string, v?: string | null) => {
  try { if (v === undefined) return localStorage.getItem(`pfa.last.${k}`); if (v) localStorage.setItem(`pfa.last.${k}`, v); } catch { /* fine */ }
  return null;
};

function TransactionDialog({ start, onClose }: { start: TxnStart; onClose: () => void }) {
  const { rows } = useAccountRows();
  const cats = useCategories();
  const income = useIncome();
  const pending = usePendingPaychecks();
  const toast = useToast();
  const today = todayISO();

  const accounts = rows ?? [];
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const startAcct = start.accountId ? byId.get(start.accountId) : undefined;
  const [mode, setMode] = useState<Mode>(() => {
    if (start.mode && start.mode !== 'spent') return start.mode;
    if (startAcct) return startAcct.type.key === 'credit_card' ? 'card' : 'debit';
    const last = remember('kind');
    return last === 'debit' ? 'debit' : 'card';
  });
  const [amount, setAmount] = useState<number | null>(start.amountCents ?? null);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);

  // Spent
  const [merchant, setMerchant] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [catTouched, setCatTouched] = useState(false);
  const [asTemplate, setAsTemplate] = useState(false);
  const [spendAcct, setSpendAcct] = useState<string | null>(
    (start.mode === 'spent' || start.mode === 'card' || start.mode === 'debit' || start.mode === 'refund') && start.accountId ? start.accountId : remember(mode === 'debit' ? 'debit' : 'card'));
  // Got paid
  const [incomeId, setIncomeId] = useState<string | null>(start.incomeId ?? null);
  const [intoAcct, setIntoAcct] = useState<string | null>(start.mode === 'paid' && start.accountId ? start.accountId : null);
  const [payDate, setPayDate] = useState<string | null>(start.payDate ?? null);
  // Transfer / pay
  const [fromAcct, setFromAcct] = useState<string | null>(start.mode === 'transfer' && start.accountId ? start.accountId : remember('from'));
  const [toAcct, setToAcct] = useState<string | null>(start.toAccountId ?? null);

  // Opened from an account before the list loaded: pick card vs debit once we know the account type.
  useEffect(() => {
    if (start.mode !== 'spent' || !start.accountId || !rows) return;
    const a = byId.get(start.accountId);
    if (a) { setMode(a.type.key === 'credit_card' ? 'card' : 'debit'); setSpendAcct(a.id); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  const cash = accounts.filter((a) => a.type.category === 'cash');
  const assets = accounts.filter((a) => a.type.class === 'asset');
  const cards = accounts.filter((a) => a.type.key === 'credit_card');
  // Cards first: they're what you pay early. Loans after.
  const debts = [...cards, ...accounts.filter((a) => a.type.class === 'liability' && a.type.key !== 'credit_card')];
  const spendable = [...cards, ...cash];
  const purchaseAccounts = mode === 'card' ? cards : cash;
  // Switching between card and debit keeps the pick only if it fits the new tab.
  useEffect(() => {
    if (!isPurchase(mode) || !rows) return;
    if (spendAcct && purchaseAccounts.some((a) => a.id === spendAcct)) return;
    const last = remember(mode);
    setSpendAcct(last && purchaseAccounts.some((a) => a.id === last) ? last : purchaseAccounts[0]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, rows]);

  // Past purchases teach the form: merchant → category and account.
  const recent = useActivity({ from: addDays(today, -180) });
  const merchants = useMemo(() => {
    const m = new Map<string, { categoryId: string | null; accountId: string | null }>();
    for (const r of recent.data ?? []) if (r.kind === 'expense' && r.description && !m.has(r.description.toLowerCase())) m.set(r.description.toLowerCase(), { categoryId: r.categoryId, accountId: r.fromAccountId });
    return m;
  }, [recent.data]);
  const merchantNames = useMemo(() => [...new Set((recent.data ?? []).filter((r) => r.kind === 'expense' && r.description).map((r) => r.description!))].slice(0, 200), [recent.data]);

  useEffect(() => {
    if (catTouched || !merchant.trim() || !cats.data) return;
    const known = merchants.get(merchant.trim().toLowerCase());
    if (known) {
      if (known.categoryId) setCategoryId(known.categoryId);
      if (known.accountId && !spendAcct && purchaseAccounts.some((a) => a.id === known.accountId)) setSpendAcct(known.accountId);
      return;
    }
    const g = guessCategory(merchant, cats.data.map((c) => c.name));
    if (g) setCategoryId(cats.data.find((c) => c.name === g)?.id ?? null);
  }, [merchant, merchants, cats.data, catTouched, spendAcct]);

  // Got paid: default to the first source; the amount starts at its minimum / usual.
  const sources = income.data ?? [];
  const src = sources.find((s) => s.id === incomeId) ?? null;
  useEffect(() => {
    if (mode !== 'paid' || incomeId || !sources.length) return;
    const firstPending = pending.data?.[0];
    setIncomeId(firstPending?.incomeId ?? sources[0]!.id);
  }, [mode, sources, incomeId, pending.data]);
  useEffect(() => {
    if (!src) return;
    if (!intoAcct) setIntoAcct(src.accountId ?? cash[0]?.id ?? null);
    const p = pending.data?.find((x) => x.incomeId === src.id);
    if (p && !payDate) { setPayDate(p.payDate); setDate(p.payDate <= today ? p.payDate : today); }
    if (amount == null && !src.varies) setAmount(src.amountCents);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src?.id, pending.data]);

  // Pay: default from checking, to the first card.
  useEffect(() => {
    if (mode === 'pay') {
      if (!toAcct || !byId.get(toAcct) || byId.get(toAcct)!.type.class !== 'liability') setToAcct(debts[0]?.id ?? null);
      if (!fromAcct || byId.get(fromAcct)?.type.class !== 'asset') setFromAcct(remember('from') ?? cash[0]?.id ?? null);
    }
    if (mode === 'transfer' && toAcct && byId.get(toAcct)?.type.class === 'liability') setToAcct(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, rows]);

  // Budget left in the chosen category this month.
  const { start: mStart, end: mEnd } = monthBounds(today);
  const monthExp = useExpenses(mStart, mEnd);
  const cat = cats.data?.find((c) => c.id === categoryId) ?? null;
  const catSpent = (monthExp.data ?? []).filter((e) => e.categoryId === categoryId).reduce((t, e) => t + e.amountCents, 0);

  const save = useWrite(async () => {
    if (!amount || amount <= 0) throw new ApiError(400, 'Enter an amount above zero');
    if (isPurchase(mode)) {
      remember('kind', mode);
      remember(mode, spendAcct);
      if (asTemplate) await api.createTemplate({ name: merchant.trim() || cat?.name || 'Quick add', amountCents: amount, categoryId });
      return api.createExpense({ categoryId, occurredOn: date, amountCents: amount, merchant: merchant.trim() || null, accountId: spendAcct, note: note.trim() || null });
    }
    if (mode === 'refund') {
      if (!spendAcct) throw new ApiError(400, 'Pick the card or account the money went back to');
      return api.receipt({ accountId: spendAcct, amountCents: amount, occurredOn: date, description: merchant.trim() || 'Refund', note: note.trim() || null, refund: true });
    }
    if (mode === 'paid') {
      if (!intoAcct) throw new ApiError(400, 'Pick the account it went into');
      return api.receipt({ incomeId: src?.id ?? null, accountId: intoAcct, amountCents: amount, occurredOn: date, payDate: src ? payDate ?? date : null, description: src ? null : note.trim() || 'Money in', note: src ? note.trim() || null : null });
    }
    if (!fromAcct || !toAcct) throw new ApiError(400, 'Pick both accounts');
    remember('from', fromAcct);
    return api.transfer({ fromAccountId: fromAcct, toAccountId: toAcct, amountCents: amount, occurredOn: date, note: note.trim() || null });
  });

  const submit = () => {
    setErr(null);
    save.mutate(undefined, {
      onSuccess: () => {
        toast(mode === 'refund' ? `Refund of ${formatMoney(amount!)} recorded` : isPurchase(mode) ? `Logged ${formatMoney(amount!)}${merchant ? ` at ${merchant}` : ''}` : mode === 'paid' ? `Recorded ${formatMoney(amount!)} in` : mode === 'pay' ? `Paid ${formatMoney(amount!)} to ${byId.get(toAcct!)?.name}` : `Moved ${formatMoney(amount!)}`);
        onClose();
      },
      onError: (e) => setErr(e instanceof ApiError ? e.issues[0]?.message ?? e.message : 'Could not save. Is the app’s server running?'),
    });
  };

  const preview = (a: AccountRow | undefined, side: 'out' | 'in') => {
    if (!a || !amount) return null;
    const liab = a.type.class === 'liability';
    const delta = (liab ? (side === 'out' ? 1 : -1) : side === 'out' ? -1 : 1) * amount;
    const next = a.balanceCents + delta;
    return <ImpactRow account={a} from={a.balanceCents} to={next} />;
  };

  return (
    <Dialog open title={mode === 'paid' ? 'Record money in' : 'Add transaction'} onClose={onClose} wide footer={
      <>
        <span className="small muted" style={{ marginRight: 'auto' }}>{err ? <span className="gain-neg">{err}</span> : clearHint(mode)}</span>
        <button onClick={onClose}>Cancel</button>
        <button className="primary" onClick={submit} disabled={save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
      </>
    }>
      <div className="txn">
        {mode !== 'paid' && <div className="txn-modes" role="tablist" aria-label="Kind of transaction">
          {MODES.map((m) => (
            <button key={m.key} role="tab" aria-selected={mode === m.key} className={mode === m.key ? 'on' : ''} onClick={() => { setMode(m.key); setErr(null); }}>
              <span className="txn-mode-icon" aria-hidden>{m.icon}</span>
              <b>{m.label}</b>
              <span className="small muted">{m.hint}</span>
            </button>
          ))}
        </div>}

        <div className="txn-amount-row">
          <label className="txn-amount">
            <span>{mode === 'paid' ? 'Amount received' : mode === 'pay' ? 'Payment amount' : 'Amount'}</span>
            <MoneyInput value={amount} onChange={setAmount} autoFocus ariaLabel="Amount" onEnter={submit} />
          </label>
          <div className="txn-date">
            <span>Date</span>
            <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
              <button className={`chip-btn ${date === today ? 'on' : ''}`} onClick={() => setDate(today)}>Today</button>
              <button className={`chip-btn ${date === addDays(today, -1) ? 'on' : ''}`} onClick={() => setDate(addDays(today, -1))}>Yesterday</button>
              <input type="date" value={date} max={addDays(today, 365)} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Date" />
            </div>
          </div>
        </div>

        {isPurchase(mode) && (
          <>
            <label className="field">What was it?
              <input list="txn-merchants" value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Trader Joe’s, Shell, Netflix" maxLength={120} />
              <datalist id="txn-merchants">{merchantNames.map((m) => <option key={m} value={m} />)}</datalist>
            </label>
            <Section title="Category" aside={cat && cat.monthlyBudgetCents ? <BudgetLeft cat={cat} spent={catSpent} adding={amount ?? 0} /> : null}>
              <CategoryChips categories={cats.data ?? []} value={categoryId} onChange={(id) => { setCategoryId(id); setCatTouched(true); }} />
            </Section>
            <Section title={mode === 'card' ? 'Which card?' : 'Which account?'}>
              <AccountChips accounts={purchaseAccounts} value={spendAcct} onChange={setSpendAcct} allowNone={mode === 'debit' ? 'Cash / not tracked' : undefined} />
            </Section>
            {spendAcct && preview(byId.get(spendAcct), 'out')}
            {mode === 'card' && spendAcct && <p className="small muted" style={{ margin: 0 }}>Adds to what you owe on the card. Your bank balance only changes when you pay the card.</p>}
            <label className="row small" style={{ gap: 8, cursor: 'pointer' }}>
              <input type="checkbox" checked={asTemplate} onChange={(e) => setAsTemplate(e.target.checked)} style={{ width: 18, minHeight: 18, margin: 0 }} />
              Save as a one-tap quick add (for things you buy often)
            </label>
          </>
        )}

        {mode === 'paid' && (
          <>
            <Section title="From">
              <div className="chips-wrap">
                {sources.map((s) => (
                  <button key={s.id} className={`pick ${incomeId === s.id ? 'on' : ''}`} onClick={() => { setIncomeId(s.id); setPayDate(null); if (!s.varies) setAmount(s.amountCents); }}>
                    <Glyph icon="💼" tint="var(--good)" size={30} /><span><b>{s.name}</b><span className="small muted">{s.varies ? `varies · min ${formatMoney(s.amountCents, { decimals: 0 })}` : formatMoney(s.amountCents)}</span></span>
                  </button>
                ))}
                <button className={`pick ${!incomeId ? 'on' : ''}`} onClick={() => { setIncomeId(null); setPayDate(null); }}>
                  <Glyph icon="🎁" tint="var(--accent)" size={30} /><span><b>Other money in</b><span className="small muted">Refund, gift, side job</span></span>
                </button>
              </div>
            </Section>
            {src && <PaycheckHelp src={src} amount={amount} pending={pending.data?.filter((p) => p.incomeId === src.id) ?? []} payDate={payDate} setPayDate={(d) => { setPayDate(d); setDate(d <= today ? d : today); }} />}
            {!src && <label className="field">Description<input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Tax refund, consulting invoice" maxLength={120} /></label>}
            <Section title="Into">
              <AccountChips accounts={assets} value={intoAcct} onChange={setIntoAcct} />
            </Section>
            {intoAcct && preview(byId.get(intoAcct), 'in')}
          </>
        )}

        {mode === 'refund' && (
          <>
            <label className="field">What was returned?
              <input list="txn-merchants" value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="e.g. Amazon return" maxLength={120} />
              <datalist id="txn-merchants">{merchantNames.map((m) => <option key={m} value={m} />)}</datalist>
            </label>
            <Section title="Money went back to"><AccountChips accounts={spendable} value={spendAcct} onChange={setSpendAcct} /></Section>
            {spendAcct && preview(byId.get(spendAcct), 'in')}
          </>
        )}

        {mode === 'transfer' && (
          <>
            <Section title="From"><AccountChips accounts={assets} value={fromAcct} onChange={setFromAcct} disabledId={toAcct} /></Section>
            <div className="txn-swap"><button className="ghost" onClick={() => { const f = fromAcct; setFromAcct(toAcct); setToAcct(f); }} aria-label="Swap from and to">⇅ Swap</button></div>
            <Section title="To"><AccountChips accounts={assets} value={toAcct} onChange={setToAcct} disabledId={fromAcct} /></Section>
            <div className="txn-impacts">{fromAcct && preview(byId.get(fromAcct), 'out')}{toAcct && preview(byId.get(toAcct), 'in')}</div>
          </>
        )}

        {mode === 'pay' && (
          <>
            <Section title="Pay which card or loan?"><AccountChips accounts={debts} value={toAcct} onChange={(v) => { setToAcct(v); setAmount(null); }} /></Section>
            {toAcct && byId.get(toAcct) && <PayHelp target={byId.get(toAcct)!} today={today} amount={amount} setAmount={setAmount} />}
            <Section title="Pay from"><AccountChips accounts={assets} value={fromAcct} onChange={setFromAcct} /></Section>
            <div className="txn-impacts">{toAcct && preview(byId.get(toAcct), 'in')}{fromAcct && preview(byId.get(fromAcct), 'out')}</div>
          </>
        )}

        {mode !== 'paid' || src ? (
          <label className="field">Note <span className="muted small">(optional)</span>
            <input value={mode === 'paid' && !src ? '' : note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={mode === 'pay' ? 'e.g. Paid early before statement' : ''} />
          </label>
        ) : null}
      </div>
    </Dialog>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="txn-section">
      <div className="txn-section-head"><span>{title}</span>{aside}</div>
      {children}
    </div>
  );
}

function AccountChips({ accounts, value, onChange, allowNone, disabledId }: {
  accounts: AccountRow[]; value: string | null; onChange: (id: string | null) => void; allowNone?: string; disabledId?: string | null;
}) {
  if (!accounts.length && !allowNone) return <p className="small muted" style={{ margin: 0 }}>No matching accounts yet. Add one on the Accounts page.</p>;
  return (
    <div className="chips-wrap">
      {accounts.map((a) => (
        <button key={a.id} className={`pick ${value === a.id ? 'on' : ''}`} onClick={() => onChange(a.id)} disabled={disabledId === a.id} aria-pressed={value === a.id}>
          <AccountGlyph account={a} size={30} />
          <span><b>{a.name}</b><span className="small muted">{a.type.class === 'liability' ? `owes ${formatMoney(a.balanceCents, { decimals: 0 })}` : formatMoney(a.balanceCents, { decimals: 0 })}</span></span>
        </button>
      ))}
      {allowNone && (
        <button className={`pick ${value == null ? 'on' : ''}`} onClick={() => onChange(null)} aria-pressed={value == null}>
          <Glyph icon="💵" tint="var(--ink-3)" size={30} /><span><b>{allowNone}</b><span className="small muted">No balance changes</span></span>
        </button>
      )}
    </div>
  );
}

function CategoryChips({ categories, value, onChange }: { categories: CategoryDTO[]; value: string | null; onChange: (id: string | null) => void }) {
  const [all, setAll] = useState(false);
  const order = ['variable', 'fixed', 'debt', 'savings', 'investing'];
  const sorted = [...categories].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  const shown = all ? sorted : sorted.slice(0, 10);
  if (value && !shown.some((c) => c.id === value)) { const c = sorted.find((x) => x.id === value); if (c) shown.push(c); }
  return (
    <div className="cat-chips">
      {shown.map((c) => (
        <button key={c.id} className={`cat-chip ${value === c.id ? 'on' : ''}`} onClick={() => onChange(value === c.id ? null : c.id)} aria-pressed={value === c.id}>
          <CategoryGlyph category={c} size={26} />{c.name}
        </button>
      ))}
      {sorted.length > 10 && <button className="cat-chip ghost" onClick={() => setAll((x) => !x)}>{all ? 'Fewer' : `+${sorted.length - 10} more`}</button>}
    </div>
  );
}

function BudgetLeft({ cat, spent, adding }: { cat: CategoryDTO; spent: number; adding: number }) {
  const budget = cat.monthlyBudgetCents ?? 0;
  const after = budget - spent - adding;
  return <span className={`small ${after < 0 ? 'gain-neg' : 'muted'}`}>{after < 0 ? `${formatMoney(-after, { decimals: 0 })} over this month` : `${formatMoney(after, { decimals: 0 })} left this month`}</span>;
}

function ImpactRow({ account, from, to }: { account: AccountRow; from: number; to: number }) {
  const liab = account.type.class === 'liability';
  const better = liab ? to < from : to > from;
  return (
    <div className="impact">
      <AccountGlyph account={account} size={28} />
      <span className="impact-name">{account.name}</span>
      <span className="num muted">{formatMoney(from)}</span>
      <span aria-hidden>→</span>
      <span className={`num ${better ? 'gain-pos' : ''}`} style={{ fontWeight: 600 }}>{formatMoney(to)}</span>
      {liab && <span className="small muted">owed</span>}
      {!liab && to < 0 && <span className="tag bad">overdrawn</span>}
    </div>
  );
}

function PaycheckHelp({ src, amount, pending, payDate, setPayDate }: {
  src: IncomeDTO; amount: number | null; pending: PendingPaycheckDTO[]; payDate: string | null; setPayDate: (d: string) => void;
}) {
  const avg = pending[0]?.averageCents ?? null;
  return (
    <div className="txn-help">
      {pending.length > 0 && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span className="small">Payday:</span>
          {pending.map((p) => <button key={p.payDate} className={`chip-btn ${payDate === p.payDate ? 'on' : ''}`} onClick={() => setPayDate(p.payDate)}>{formatDate(p.payDate, 'short')}</button>)}
        </div>
      )}
      {src.varies ? (
        <div className="small">
          Minimum <b>{formatMoney(src.amountCents, { decimals: 0 })}</b>{avg ? <> · recent average <b>{formatMoney(avg, { decimals: 0 })}</b></> : null}
          {amount != null && amount > src.amountCents && <> · <span className="gain-pos">{formatMoney(amount - src.amountCents)} above your minimum</span></>}
          {amount != null && amount < src.amountCents && <> · <span className="gain-neg">{formatMoney(src.amountCents - amount)} below your minimum</span></>}
        </div>
      ) : <div className="small muted">Usual amount {formatMoney(src.amountCents)}. Change it if this one was different.</div>}
    </div>
  );
}

function PayHelp({ target, today, amount, setAmount }: { target: AccountRow; today: string; amount: number | null; setAmount: (c: number) => void }) {
  const { rows } = useAccountRows();
  const bills = useRecurring();
  const loanPay = loanPayments(rows ?? [], bills.data ?? []).get(target.id);
  const isCard = target.type.key === 'credit_card';
  const t = cardTiming(today, target.statementDay, target.dueDay);
  const presets = isCard
    ? cardPaymentPresets(target.balanceCents, target.creditLimitCents, target.minPaymentCents)
    : [
      ...(loanPay ? [{ key: 'min', label: loanPay.source === 'bill' ? `Usual (${loanPay.billName})` : 'Monthly payment', cents: loanPay.cents, hint: '' }] : []),
      ...(target.balanceCents > 0 ? [{ key: 'full', label: 'Pay off in full', cents: target.balanceCents, hint: '' }] : []),
    ];
  const util = (bal: number) => (target.creditLimitCents ? Math.max(0, Math.floor((bal / target.creditLimitCents) * 100)) : null);
  return (
    <div className="txn-help">
      {isCard && (t.statementCloses ? (
        <div className="pay-timing">
          <span>🗓️ Statement closes <b>{formatDate(t.statementCloses, 'short')}</b>{t.daysToClose === 0 ? ' (today)' : t.daysToClose != null ? ` (in ${t.daysToClose} day${t.daysToClose === 1 ? '' : 's'})` : ''}.</span>
          <span>{t.payBy === today ? <>Pay <b>today</b></> : <>Pay by <b>{formatDate(t.payBy, 'short')}</b></>} so the lower balance is what gets reported to the credit bureaus.</span>
          {t.due && <span className="muted">Payment due {formatDate(t.due, 'short')}.</span>}
        </div>
      ) : <div className="small muted">Add this card’s statement day (Accounts → Edit) to see the best day to pay.</div>)}
      {presets.length > 0 && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {presets.map((p) => (
            <button key={p.key} className={`chip-btn ${amount === p.cents ? 'on' : ''}`} onClick={() => setAmount(p.cents)} title={p.hint}>
              {p.label} · {formatMoney(p.cents, { decimals: 0 })}
            </button>
          ))}
        </div>
      )}
      {isCard && target.creditLimitCents ? (
        <div className="small">
          Using <b>{util(target.balanceCents)}%</b> of your limit now{amount ? <> → <b className="gain-pos">{util(target.balanceCents - amount)}%</b> after this payment</> : null}. Under 10% is best for your score.
        </div>
      ) : null}
    </div>
  );
}

/** How long the bank typically takes, so the "pending" state isn't a surprise. */
function clearHint(mode: Mode) {
  const days = isPurchase(mode) ? clearDays('expense', 'out') : mode === 'refund' ? clearDays('refund', 'in') : mode === 'paid' ? clearDays('paycheck', 'in')
    : mode === 'transfer' ? clearDays('transfer', 'in') : clearDays('card_payment', 'in');
  if (days === 0) return 'Counted as soon as you save.';
  return `Counted now. Your bank usually shows it in ~${days} day${days === 1 ? '' : 's'}; until then it's marked pending.`;
}
