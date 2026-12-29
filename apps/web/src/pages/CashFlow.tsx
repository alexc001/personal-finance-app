import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BUDGET_GROUPS, BUDGET_GROUP_LABEL, FREQUENCIES, FREQUENCY_LABEL, billTargets, formatDate, formatMoney, nextOccurrence, splitLoanPayment,
  toMonthly, todayISO, type CategoryDTO, type Frequency, type IncomeDTO, type RecurringDTO,
} from '@pfa/core';
import { api } from '../lib/api';
import { useAccountRows, useCategories, useIncome, useRecurring, useWrite, type AccountRow } from '../lib/data';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { MoneyInput } from '../components/MoneyInput';
import { ErrorState, Loading } from '../components/States';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { AccountGlyph, CategoryGlyph, Glyph } from '../components/Glyph';
import { PaycheckHistory, PaycheckPrompt } from '../components/Paychecks';
import { useAddTransaction } from '../components/TransactionDialog';

export function CashFlow() {
  const today = todayISO();
  const income = useIncome();
  const cats = useCategories();
  const bills = useRecurring();
  const { rows: accounts } = useAccountRows();
  const addTxn = useAddTransaction();
  const [incomeForm, setIncomeForm] = useState<{ item?: IncomeDTO } | null>(null);
  const [billForm, setBillForm] = useState<{ item?: RecurringDTO } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; run: () => void } | null>(null);
  const delIncome = useWrite((id: string) => api.deleteIncome(id));
  const delBill = useWrite((id: string) => api.deleteRecurring(id));

  const err = income.error ?? cats.error ?? bills.error;
  if (err) return <ErrorState error={err} />;
  if (!income.data || !cats.data || !bills.data) return <Loading />;

  const catById = new Map(cats.data.map((c) => [c.id, c]));
  const monthlyIncome = income.data.reduce((t, i) => t + toMonthly(i.amountCents, i.frequency), 0);
  const monthlyBills = bills.data.reduce((t, b) => t + toMonthly(b.amountCents, b.frequency), 0);
  const debtPlan = (accounts ?? []).filter((a) => a.type.class === 'liability' && a.balanceCents > 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Income & Bills</h1>
          <p>Your take-home pay and recurring bills. Day-to-day spending lives in <Link to="/activity">Transactions</Link>; the Budget page turns all of it into a plan.</p>
        </div>
      </div>

      <div className="stack">
        <div className="grid grid-kpi">
          <Kpi label="Take-home per month" value={monthlyIncome} sub={`${income.data.length} source${income.data.length === 1 ? '' : 's'}, averaged`} />
          <Kpi label="Bills per month" value={monthlyBills} sub={`${bills.data.length} recurring`} />
          <Kpi label="Left after bills" value={monthlyIncome - monthlyBills} sub="Before savings and spending" />
          <Kpi label="Bills take" text={monthlyIncome > 0 ? `${Math.round((monthlyBills / monthlyIncome) * 100)}%` : '—'} sub="of your take-home pay" />
        </div>

        <PaycheckPrompt />

        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <div className="card" style={{ padding: 0 }}>
            <div className="card-head" style={{ padding: '18px 20px 0' }}>
              <div><h2>Income</h2><span className="small muted">Enter take-home pay (after taxes and payroll deductions)</span></div>
              <div className="row" style={{ gap: 8 }}>
                <button onClick={() => addTxn({ mode: 'paid' })} title="A paycheck, or one-time money like a tax refund or side job">💰 Record money in</button>
                <button onClick={() => setIncomeForm({})}><Icon name="plus" size={16} /> Add source</button>
              </div>
            </div>
            <table>
              <tbody>
                {income.data.map((i) => (
                  <tr key={i.id}>
                    <td><div className="name-cell"><Glyph icon="💼" tint="var(--good)" size={34} /><div>
                      <div style={{ fontWeight: 500 }}>{i.name}{i.varies && <span className="tag" style={{ marginLeft: 6 }}>varies</span>}</div>
                      <div className="small muted">{FREQUENCY_LABEL[i.frequency]}{i.nextPayOn ? ` · next ${formatDate(nextOccurrence(i.nextPayOn, i.frequency, today) ?? i.nextPayOn, 'short')}` : ''}</div>
                      <Linked accountId={i.accountId} accounts={accounts} verb="into" auto={!i.varies} ask={i.varies} />
                    </div></div></td>
                    <td className="r num">{i.varies && <span className="small muted">min </span>}{formatMoney(i.amountCents)}<div className="small muted">{formatMoney(toMonthly(i.amountCents, i.frequency))}/mo</div></td>
                    <td className="r" style={{ width: 90 }}>
                      <button className="icon ghost" aria-label="Edit" onClick={() => setIncomeForm({ item: i })}><Icon name="edit" size={15} /></button>
                      <button className="icon ghost danger" aria-label="Delete" onClick={() => setConfirm({ title: `Delete ${i.name}?`, run: () => delIncome.mutate(i.id) })}><Icon name="trash" size={15} /></button>
                    </td>
                  </tr>
                ))}
                {!income.data.length && <tr><td className="muted small">No income yet. Add each paycheck source, e.g. your job paid every two weeks.</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="card" style={{ padding: 0 }}>
            <div className="card-head" style={{ padding: '18px 20px 0' }}>
              <div><h2>Recurring bills</h2><span className="small muted">Rent, utilities, subscriptions, loan payments</span></div>
              <button onClick={() => setBillForm({})}><Icon name="plus" size={16} /> Add</button>
            </div>
            <table>
              <tbody>
                {[...bills.data].sort((a, b) => (catById.get(a.categoryId)?.sortOrder ?? 0) - (catById.get(b.categoryId)?.sortOrder ?? 0)).map((b) => {
                  const next = b.nextDueOn ? nextOccurrence(b.nextDueOn, b.frequency, today) : null;
                  return (
                    <tr key={b.id}>
                      <td><div className="name-cell">{catById.get(b.categoryId) && <CategoryGlyph category={catById.get(b.categoryId)!} size={34} />}<div>
                        <div style={{ fontWeight: 500 }}>{b.name}{b.autopay && <span className="tag" style={{ marginLeft: 6 }}>Autopay</span>}</div>
                        <div className="small muted">{catById.get(b.categoryId)?.name} · {FREQUENCY_LABEL[b.frequency]}{next ? ` · next ${formatDate(next, 'short')}` : ''}</div>
                        <Linked accountId={b.accountId} accounts={accounts} verb="from" auto payTo={billTargets(b)} />
                      </div></div></td>
                      <td className="r num">{formatMoney(b.amountCents)}</td>
                      <td className="r" style={{ width: 90 }}>
                        <button className="icon ghost" aria-label="Edit" onClick={() => setBillForm({ item: b })}><Icon name="edit" size={15} /></button>
                        <button className="icon ghost danger" aria-label="Delete" onClick={() => setConfirm({ title: `Delete ${b.name}?`, run: () => delBill.mutate(b.id) })}><Icon name="trash" size={15} /></button>
                      </td>
                    </tr>
                  );
                })}
                {!bills.data.length && <tr><td className="muted small">No bills yet.</td></tr>}
              </tbody>
            </table>
            {debtPlan.length > 0 && (
              <p className="small muted" style={{ padding: '0 20px 16px', margin: 0 }}>
                Tip: add your loan and card payments here under Debt payments so they count in your budget. Your debt payoff plan on the Overview shows how much each one needs.
              </p>
            )}
          </div>
        </div>

        {income.data.some((i) => i.varies) && <PaycheckHistory sources={income.data.filter((i) => i.varies)} />}

      </div>

      {incomeForm && <IncomeDialog item={incomeForm.item} accounts={accounts ?? []} onClose={() => setIncomeForm(null)} />}
      {billForm && <BillDialog item={billForm.item} categories={cats.data} accounts={accounts ?? []} onClose={() => setBillForm(null)} />}
      <ConfirmDialog open={!!confirm} title={confirm?.title ?? ''} message="This can't be undone." onClose={() => setConfirm(null)} onConfirm={() => { confirm?.run(); setConfirm(null); }} />
    </>
  );
}

/** "↳ from Checking · auto" under a bill or paycheck, or a nudge to link one. */
function Linked({ accountId, accounts, verb, auto, ask, payTo = [] }: { accountId: string | null; accounts?: AccountRow[]; verb: string; auto?: boolean; ask?: boolean; payTo?: string[] }) {
  const a = accountId ? accounts?.find((x) => x.id === accountId) : undefined;
  const targets = payTo.map((id) => accounts?.find((x) => x.id === id)).filter((x): x is AccountRow => !!x);
  const p = targets.length === 1 ? targets[0] : targets.length > 1 ? { name: `${targets.length} loans` } : undefined;
  if (!a) return <div className="small linked none">Not linked to an account</div>;
  return (
    <div className="small linked">
      <AccountGlyph account={a} size={16} /> {verb} {a.name}{p && <> → {p.name}</>}
      {ask ? <span className="tag">asks each payday</span> : auto ? <span className="tag good">auto-tracked</span> : null}
    </div>
  );
}

function Kpi({ label, value = 0, text, sub }: { label: string; value?: number; text?: string; sub: string }) {
  return <div className="card kpi"><div className="k-label">{label}</div><div className={`k-value ${value < 0 ? 'gain-neg' : ''}`}>{text ?? formatMoney(value, { decimals: 0 })}</div><div className="k-sub">{sub}</div></div>;
}

function IncomeDialog({ item, accounts, onClose }: { item?: IncomeDTO; accounts: AccountRow[]; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [accountId, setAccountId] = useState(item?.accountId ?? '');
  const [varies, setVaries] = useState(item?.varies ?? false);
  const [amount, setAmount] = useState<number | null>(item?.amountCents ?? null);
  const [freq, setFreq] = useState<Frequency>(item?.frequency ?? 'biweekly');
  const [next, setNext] = useState(item?.nextPayOn ?? '');
  const toast = useToast();
  const save = useWrite(() => {
    const b = { name: name.trim(), amountCents: amount ?? 0, frequency: freq, nextPayOn: next || null, accountId: accountId || null, varies };
    return item ? api.updateIncome(item.id, b) : api.createIncome(b);
  });
  return (
    <Dialog open title={item ? 'Edit income' : 'Add income'} onClose={onClose} footer={
      <><button onClick={onClose}>Cancel</button><button className="primary" disabled={!name.trim() || !amount || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => { toast('Saved'); onClose(); } })}>Save</button></>
    }>
      <div className="form-grid">
        <label className="field full">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Work paycheck" autoFocus maxLength={80} /></label>
        <label className="full row toggle-row">
          <input type="checkbox" checked={varies} onChange={(e) => setVaries(e.target.checked)} />
          <span><b>The amount changes each paycheck</b><span className="small muted">Overtime, shifts, commission. Each payday the app asks what you actually got.</span></span>
        </label>
        <label className="field">{varies ? 'Minimum take-home per paycheck' : 'Take-home per paycheck'} <span className="hint">{varies ? 'What you can always count on; budgets plan on this' : 'The amount deposited'}</span><MoneyInput value={amount} onChange={setAmount} /></label>
        <label className="field">Paid
          <select value={freq} onChange={(e) => setFreq(e.target.value as Frequency)}>{FREQUENCIES.filter((f) => f !== 'none').map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}</select>
        </label>
        <label className="field">A recent or upcoming payday <span className="hint">Needed for tracking</span><input type="date" value={next} onChange={(e) => setNext(e.target.value)} /></label>
        <label className="field">Deposited into
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Don’t track against an account</option>
            {accounts.filter((a) => a.type.class === 'asset').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        {accountId && (
          <div className="tip full">
            {varies ? 'On each payday you’ll be asked how much landed, and it’s added to that account.' : 'On each payday this amount is added to that account automatically.'}
            {' '}Tracking starts from today; your current balance already includes past paychecks.
          </div>
        )}
        <div className="tip">Use the net amount from your pay stub. 401(k), HSA and insurance deductions are already taken out, so don't count them again in your budget.</div>
      </div>
    </Dialog>
  );
}

function BillDialog({ item, categories, accounts, onClose }: { item?: RecurringDTO; categories: CategoryDTO[]; accounts: AccountRow[]; onClose: () => void }) {
  const [name, setName] = useState(item?.name ?? '');
  const [accountId, setAccountId] = useState(item?.accountId ?? '');
  const [payTo, setPayTo] = useState<string[]>(item ? billTargets(item) : []);
  const [amount, setAmount] = useState<number | null>(item?.amountCents ?? null);
  const [freq, setFreq] = useState<Frequency>(item?.frequency ?? 'monthly');
  const [categoryId, setCategoryId] = useState(item?.categoryId ?? categories[0]?.id ?? '');
  const [due, setDue] = useState(item?.nextDueOn ?? '');
  const [autopay, setAutopay] = useState(item?.autopay ?? false);
  const toast = useToast();
  const save = useWrite(() => {
    const b = { name: name.trim(), amountCents: amount ?? 0, frequency: freq, categoryId, nextDueOn: due || null, autopay, accountId: accountId || null,
      payToAccountId: payTo.length === 1 ? payTo[0]! : null, payToAccountIds: payTo.length > 1 ? payTo : null };
    return item ? api.updateRecurring(item.id, b) : api.createRecurring(b);
  });
  return (
    <Dialog open title={item ? 'Edit bill' : 'Add recurring bill'} onClose={onClose} footer={
      <><button onClick={onClose}>Cancel</button><button className="primary" disabled={!name.trim() || amount == null || !categoryId || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => { toast('Saved'); onClose(); } })}>Save</button></>
    }>
      <div className="form-grid">
        <label className="field full">Name<input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rent, Netflix, SoFi payment" autoFocus maxLength={80} /></label>
        <label className="field">Amount<MoneyInput value={amount} onChange={setAmount} /></label>
        <label className="field">How often
          <select value={freq} onChange={(e) => setFreq(e.target.value as Frequency)}>{FREQUENCIES.filter((f) => f !== 'none').map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}</select>
        </label>
        <label className="field">Category
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            {BUDGET_GROUPS.map((g) => <optgroup key={g} label={BUDGET_GROUP_LABEL[g]}>{categories.filter((c) => c.group === g).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}
          </select>
        </label>
        <label className="field">Next due date <span className="hint">Needed for tracking</span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
        <label className="field">Paid from
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
            <option value="">Don’t track against an account</option>
            <optgroup label="Bank accounts">{accounts.filter((a) => a.type.category === 'cash').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>
            <optgroup label="Charged to a card">{accounts.filter((a) => a.type.key === 'credit_card').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</optgroup>
          </select>
        </label>
        <PaysDown accounts={accounts.filter((a) => a.type.class === 'liability' && a.id !== accountId)} value={payTo} onChange={setPayTo} amount={amount} freq={freq} />
        {accountId && (
          <div className="tip full">
            On each due date this is recorded automatically: {accounts.find((a) => a.id === accountId)?.name} {accounts.find((a) => a.id === accountId)?.type.class === 'liability' ? 'goes up' : 'goes down'} by the amount
            {payTo.length === 1 ? <>, and {accounts.find((a) => a.id === payTo[0])?.name} goes down by the same amount (until your next balance update, which also picks up interest)</>
              : payTo.length > 1 ? <>, and the payment is split across the {payTo.length} loans below (until your next balance updates, which also pick up interest)</> : null}. Tracking starts from today.
          </div>
        )}
        <label className="full row" style={{ gap: 8, fontSize: 14 }}>
          <input type="checkbox" checked={autopay} onChange={(e) => setAutopay(e.target.checked)} style={{ width: 18, minHeight: 18 }} /> Paid automatically (autopay)
        </label>
      </div>
    </Dialog>
  );
}

/**
 * Which loans or cards this bill pays down. One servicer payment often covers several loans
 * (Edfinancial, Nelnet…), so loans at the same institution can be picked together in one tap.
 */
function PaysDown({ accounts, value, onChange, amount, freq }: { accounts: AccountRow[]; value: string[]; onChange: (ids: string[]) => void; amount: number | null; freq: Frequency }) {
  const [open, setOpen] = useState(value.length > 0);
  const groups = new Map<string, AccountRow[]>();
  for (const a of accounts) if (a.institution && a.type.key !== 'credit_card') groups.set(a.institution, [...(groups.get(a.institution) ?? []), a]);
  const multi = [...groups.entries()].filter(([, list]) => list.length > 1);
  const set = new Set(value);
  const toggle = (id: string) => onChange(set.has(id) ? value.filter((x) => x !== id) : [...value, id]);
  const split = value.length > 1 && amount
    ? splitLoanPayment(toMonthly(amount, freq), value.map((id) => accounts.find((a) => a.id === id)).filter((a): a is AccountRow => !!a)
      .map((a) => ({ id: a.id, balanceCents: a.balanceCents, aprPpm: a.ratePpm ?? 0 })))
    : null;
  if (!open) {
    return (
      <div className="field full">Pays down <span className="hint">For loan or card payments</span>
        <button type="button" className="ghost" style={{ justifySelf: 'start' }} onClick={() => setOpen(true)}>Nothing (a regular bill) · change</button>
      </div>
    );
  }
  return (
    <div className="field full">
      <span>Pays down <span className="hint">Pick the loan or card. One payment that covers several loans? Pick them all and it's split.</span></span>
      {multi.length > 0 && (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          {multi.map(([inst, list]) => {
            const all = list.every((a) => set.has(a.id));
            return <button key={inst} type="button" className={`chip-btn ${all ? 'on' : ''}`} onClick={() => onChange(all ? value.filter((id) => !list.some((a) => a.id === id)) : [...new Set([...value, ...list.map((a) => a.id)])])}>All {inst} loans ({list.length})</button>;
          })}
          {value.length > 0 && <button type="button" className="chip-btn" onClick={() => onChange([])}>Clear</button>}
        </div>
      )}
      <div className="checklist paysdown" style={{ maxHeight: 240 }}>
        {[...accounts].sort((x, y) => Number(set.has(y.id)) - Number(set.has(x.id)) || Number(x.type.key === 'credit_card') - Number(y.type.key === 'credit_card')).map((a) => (
          <label key={a.id} className="check-row">
            <input type="checkbox" checked={set.has(a.id)} onChange={() => toggle(a.id)} />
            <span className="grow">{a.name}<span className="small muted"> · {formatMoney(a.balanceCents, { decimals: 0 })}{a.ratePpm != null ? ` at ${(a.ratePpm / 10_000).toFixed(2)}%` : ''}</span></span>
            {split?.has(a.id) && <span className="num small">≈ {formatMoney(split.get(a.id)!)}/mo</span>}
          </label>
        ))}
      </div>
      {split && <span className="small muted">Split like servicers do: in proportion to each loan's own monthly installment, so higher-rate loans get a little more. Your statement shows the exact split.</span>}
    </div>
  );
}
