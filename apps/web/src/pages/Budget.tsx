import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BUDGET_GROUPS, BUDGET_GROUP_LABEL, GROUP_EMOJI, defaultCategoryIcon, addDays, formatDate, formatMoney, monthBounds, monthPlan, nextOccurrence, todayISO,
  type BudgetGroup, type CategoryPlan,
} from '@pfa/core';
import { api } from '../lib/api';
import { useCategories, useExpenses, useIncome, useRecurring, useWrite } from '../lib/data';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { BudgetFlow } from '../charts/BudgetFlow';
import { buildFlow } from '../lib/flow';
import { useAddTransaction } from '../components/TransactionDialog';
import { MoneyInput } from '../components/MoneyInput';
import { Empty, ErrorState, Loading } from '../components/States';
import { Icon } from '../components/Icon';
import { GROUP_COLOR, SpendingPace } from '../components/SpendingPace';
import { useToast } from '../components/Toast';
import { CategoryGlyph, IconPicker } from '../components/Glyph';

const ORDER: BudgetGroup[] = ['fixed', 'debt', 'savings', 'investing', 'variable'];

export function Budget() {
  const today = todayISO();
  const { start, end } = monthBounds(today);
  const income = useIncome();
  const cats = useCategories();
  const bills = useRecurring();
  const exp = useExpenses(start, end);
  const addTxn = useAddTransaction();
  const [adding, setAdding] = useState<BudgetGroup | null>(null);

  const plan = useMemo(() => {
    if (!income.data || !cats.data || !bills.data || !exp.data) return null;
    return monthPlan({ incomes: income.data, categories: cats.data, recurring: bills.data, expenses: exp.data, today });
  }, [income.data, cats.data, bills.data, exp.data, today]);

  const err = income.error ?? cats.error ?? bills.error ?? exp.error;
  if (err) return <ErrorState error={err} />;
  if (!plan || !cats.data || !bills.data || !income.data) return <Loading />;

  const monthName = new Date(`${start}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const upcoming = bills.data
    .map((b) => ({ b, next: b.nextDueOn ? nextOccurrence(b.nextDueOn, b.frequency, today) : null }))
    .filter((x) => x.next && x.next <= addDays(today, 14))
    .sort((a, b) => a.next!.localeCompare(b.next!));
  const catById = new Map(cats.data.map((c) => [c.id, c]));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Budget</h1>
          <p>{monthName} · what's planned, what's spent, and what's actually left.</p>
        </div>
        <div className="row">
          <Link className="btn" to="/cash-flow">Income & bills</Link>
          <button className="primary" onClick={() => addTxn({ mode: 'spent' })}><Icon name="plus" size={16} /> Add transaction</button>
        </div>
      </div>

      {income.data.length === 0 ? (
        <Empty title="Start with your take-home pay" action={<Link className="btn primary" to="/cash-flow">Add income</Link>}>
          Add what actually lands in your checking account each payday. Then add your bills and set budgets, and this page tells you what you can spend.
        </Empty>
      ) : (
        <div className="stack">
          <div className="card hero hero-budget">
            <div>
              <div className="label">Left to spend this month</div>
              <div className="big" style={{ color: plan.safeToSpendCents < 0 ? 'var(--bad)' : undefined }}>{formatMoney(plan.safeToSpendCents)}</div>
              <div className="delta">
                {plan.safeToSpendCents > 0
                  ? `About ${formatMoney(plan.weeklyAllowanceCents, { decimals: 0 })} a week for the ${plan.daysLeftInMonth} day${plan.daysLeftInMonth === 1 ? '' : 's'} left`
                  : plan.safeToSpendCents < 0 ? 'You’re past your plan this month. Every extra dollar now comes out of savings goals or next month.' : 'Nothing left beyond your plan this month'}
              </div>
            </div>
            <div className="hero-split">
              <div><b>{formatMoney(plan.discretionaryCents, { decimals: 0 })}</b><span>Unplanned money</span></div>
              <div><b>{formatMoney(plan.unplannedSpentCents + plan.overspendCents, { decimals: 0 })}</b><span>Already used</span></div>
            </div>
          </div>

          <SpendingPace />

          <FlowCard />

          <div className="grid grid-2" style={{ alignItems: 'start' }}>
            <PlanCard plan={plan} />
            <div className="card">
              <div className="card-head"><h2>Bills in the next 2 weeks</h2><Link className="small" to="/cash-flow">All bills</Link></div>
              {upcoming.length === 0 ? (
                <p className="muted small" style={{ margin: 0 }}>{bills.data.length ? 'Nothing due in the next 14 days.' : 'Add recurring bills on the Income & bills page to see what’s coming up.'}</p>
              ) : (
                <table><tbody>
                  {upcoming.map(({ b, next }) => (
                    <tr key={b.id}>
                      <td>
                        <div className="name-cell">
                          {catById.get(b.categoryId) && <CategoryGlyph category={catById.get(b.categoryId)!} size={32} />}
                          <div className="nc-text">
                            <div style={{ fontWeight: 500 }}>{b.name}{b.autopay && <span className="tag" style={{ marginLeft: 6 }}>autopay</span>}</div>
                            <div className="small muted">{formatDate(next!, 'short')} · {next === today ? 'today' : `in ${Math.round((Date.parse(next!) - Date.parse(today)) / 864e5)} days`}</div>
                          </div>
                        </div>
                      </td>
                      <td className="r num">{formatMoney(b.amountCents)}</td>
                    </tr>
                  ))}
                </tbody></table>
              )}
            </div>
          </div>

          <div className="card" style={{ padding: 0, scrollMarginTop: 20 }} id="budget-amounts">
            <div className="card-head" style={{ padding: '18px 20px 0' }}>
              <div><h2>Budget amounts</h2><span className="small muted">Set a monthly amount, or leave it blank to use the category's bills. Overspending comes out of what's left.</span></div>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Category</th><th className="r" style={{ width: 170 }}>Planned / month</th><th style={{ width: '30%' }}>Spent</th><th className="r">Left</th><th /></tr></thead>
                <tbody>
                  {ORDER.map((g) => (
                    <GroupRows key={g} group={g} rows={plan.categories.filter((c) => c.group === g)} onAdd={() => setAdding(g)} />
                  ))}
                  {plan.unplannedSpentCents > 0 && (
                    <tr><td colSpan={5} className="small muted">{formatMoney(plan.unplannedSpentCents)} spent in uncategorized or unplanned categories this month. It comes out of your unplanned money.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {adding && <AddCategory group={adding} onClose={() => setAdding(null)} />}
    </>
  );
}

function PlanCard({ plan }: { plan: ReturnType<typeof monthPlan> }) {
  const segments = [...ORDER.map((g) => ({ k: g as BudgetGroup | 'left', label: BUDGET_GROUP_LABEL[g], v: plan.byGroup[g] })), { k: 'left' as const, label: 'Unplanned', v: Math.max(0, plan.discretionaryCents) }].filter((s) => s.v > 0);
  const total = Math.max(plan.incomeCents, plan.plannedTotalCents, 1);
  return (
    <div className="card">
      <div className="card-head"><h2>Monthly plan</h2><span className="small muted">From your take-home pay</span></div>
      <div style={{ display: 'flex', gap: 2, height: 18, borderRadius: 6, overflow: 'hidden', marginBottom: 14 }} role="img" aria-label="Income split by group">
        {segments.map((s) => <span key={s.k} title={`${s.label}: ${formatMoney(s.v, { decimals: 0 })}`} style={{ width: `${(s.v / total) * 100}%`, background: GROUP_COLOR[s.k], opacity: s.k === 'left' ? 0.35 : 1 }} />)}
      </div>
      <table>
        <tbody>
          <tr><td><b>Take-home income</b></td><td className="r num"><b>{formatMoney(plan.incomeCents)}</b></td></tr>
          {ORDER.map((g) => (
            <tr key={g}><td><span className="row" style={{ gap: 8 }}><span className="dot" style={{ background: GROUP_COLOR[g] }} />{BUDGET_GROUP_LABEL[g]}</span></td><td className="r num">−{formatMoney(plan.byGroup[g])}</td></tr>
          ))}
          <tr>
            <td><b>Unplanned money</b><div className="small muted">What you can spend without touching your goals</div></td>
            <td className={`r num ${plan.discretionaryCents < 0 ? 'gain-neg' : ''}`} style={{ fontSize: 18 }}><b>{formatMoney(plan.discretionaryCents)}</b></td>
          </tr>
        </tbody>
      </table>
      {plan.discretionaryCents < 0 && <div className="error-box" style={{ marginTop: 12 }}>Your plan is {formatMoney(-plan.discretionaryCents)} more than your income. Trim a budget or a savings target.</div>}
    </div>
  );
}

function GroupRows({ group, rows, onAdd }: { group: BudgetGroup; rows: CategoryPlan[]; onAdd: () => void }) {
  const update = useWrite((p: { id: string; cents: number | null }) => api.updateCategory(p.id, { monthlyBudgetCents: p.cents }));
  const setIcon = useWrite((p: { id: string; icon: string | null }) => api.updateCategory(p.id, { icon: p.icon }));
  const iconOf = new Map((useCategories().data ?? []).map((c) => [c.id, c.icon]));
  const del = useWrite((id: string) => api.deleteCategory(id));
  const [deleting, setDeleting] = useState<CategoryPlan | null>(null);
  return (
    <>
      <tr className="group">
        <td colSpan={4}><span className="row" style={{ gap: 8 }}><span className="dot" style={{ background: GROUP_COLOR[group] }} />{GROUP_EMOJI[group]} {BUDGET_GROUP_LABEL[group]}</span></td>
        <td className="r"><button className="ghost small" onClick={onAdd}><Icon name="plus" size={14} /> Add</button></td>
      </tr>
      {rows.map((c) => {
        const pct = c.plannedCents > 0 ? Math.min(100, (c.spentCents / c.plannedCents) * 100) : c.spentCents > 0 ? 100 : 0;
        const over = c.overCents > 0;
        // Bill-driven categories (rent, utilities) aren't tracked as spending unless you log expenses in them.
        const billsOnly = c.billsCents > 0 && c.spentCents === 0 && c.plannedCents === c.billsCents;
        return (
          <tr key={c.id}>
            <td>
              <div className="name-cell">
                <IconPicker value={iconOf.get(c.id)} fallback={defaultCategoryIcon(c.name, c.group)} size={34} label={`Change icon for ${c.name}`}
                  onChange={(icon) => setIcon.mutate({ id: c.id, icon })} />
                <div className="nc-text">{c.name}{c.billsCents > 0 && <div className="small muted">Bills {formatMoney(c.billsCents)}/mo</div>}</div>
              </div>
            </td>
            <td className="r">
              <BudgetCell value={c.plannedCents} fromBills={c.billsCents} onSave={(cents) => update.mutate({ id: c.id, cents })} />
            </td>
            {billsOnly ? (
              <td colSpan={2} className="small muted">Covered by your recurring bills</td>
            ) : (
              <>
                <td>
                  <div className="meter" style={{ marginTop: 0 }}><span style={{ width: `${pct}%`, background: over ? 'var(--bad)' : GROUP_COLOR[group] }} /></div>
                  <div className="small muted mono" style={{ marginTop: 4 }}>{formatMoney(c.spentCents)}{c.plannedCents ? ` of ${formatMoney(c.plannedCents, { decimals: 0 })}` : ''}</div>
                </td>
                <td className={`r num ${over ? 'gain-neg' : ''}`}>{over ? `−${formatMoney(c.overCents)}` : c.plannedCents ? formatMoney(c.remainingCents) : '—'}</td>
              </>
            )}
            <td className="r"><button className="icon ghost danger" aria-label={`Delete ${c.name}`} title="Delete category" onClick={() => setDeleting(c)}><Icon name="trash" size={14} /></button></td>
          </tr>
        );
      })}
      <ConfirmDialog
        open={!!deleting} title={`Delete ${deleting?.name}?`} busy={del.isPending} onClose={() => setDeleting(null)}
        message={deleting?.billsCents ? 'This also deletes the recurring bills in this category. Expenses logged here become uncategorized.' : 'Expenses logged in this category become uncategorized.'}
        onConfirm={() => deleting && del.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
      />
    </>
  );
}

/** Click to edit; saves on blur or Enter. Empty = use the category's bills. */
function BudgetCell({ value, fromBills, onSave }: { value: number; fromBills: number; onSave: (c: number | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState<number | null>(value || null);
  if (!editing) {
    return (
      <button className="ghost mono" style={{ marginLeft: 'auto' }} onClick={() => { setV(value || null); setEditing(true); }} title="Click to set a monthly amount">
        {value ? formatMoney(value) : <span className="muted">Set</span>}
      </button>
    );
  }
  const done = () => { setEditing(false); if ((v ?? 0) !== value) onSave(v); };
  return (
    <div onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) done(); }}>
      <MoneyInput value={v} onChange={setV} autoFocus onEnter={done} placeholder={fromBills ? formatMoney(fromBills).replace('$', '') : '0.00'} />
    </div>
  );
}

function AddCategory({ group, onClose }: { group: BudgetGroup; onClose: () => void }) {
  const [name, setName] = useState('');
  const [budget, setBudget] = useState<number | null>(null);
  const toast = useToast();
  const save = useWrite(() => api.createCategory({ name: name.trim(), group, monthlyBudgetCents: budget }));
  return (
    <Dialog open title={`New ${BUDGET_GROUP_LABEL[group].toLowerCase()} category`} onClose={onClose} footer={
      <><button onClick={onClose}>Cancel</button><button className="primary" disabled={!name.trim() || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => { toast('Category added'); onClose(); } })}>Add</button></>
    }>
      <div className="form-grid">
        <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} /></label>
        <label className="field">Monthly amount <span className="hint">Optional</span><MoneyInput value={budget} onChange={setBudget} /></label>
        <label className="field full">Group
          <select value={group} disabled>{BUDGET_GROUPS.map((g) => <option key={g} value={g}>{BUDGET_GROUP_LABEL[g]}</option>)}</select>
        </label>
      </div>
    </Dialog>
  );
}

/** Sankey of the month: plan, or what's actually happened so far. */
export function FlowCard({ compact = false }: { compact?: boolean }) {
  const today = todayISO();
  const { start, end } = monthBounds(today);
  const [mode, setMode] = useState<'plan' | 'actual'>('plan');
  const income = useIncome(); const cats = useCategories(); const bills = useRecurring(); const exp = useExpenses(start, end);
  const flow = useMemo(() => {
    if (!income.data || !cats.data || !bills.data || !exp.data) return null;
    return buildFlow({ incomes: income.data, categories: cats.data, recurring: bills.data, expenses: exp.data, today, mode });
  }, [income.data, cats.data, bills.data, exp.data, today, mode]);
  if (!flow || !income.data?.length) return null;
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Where your money goes</h2><span className="small muted">{mode === 'plan' ? 'Your monthly plan, from take-home pay to every bill' : 'This month so far: bills plus what you’ve logged'}. Hover a band for details.</span></div>
        <div className="row">
          <div className="seg" role="group" aria-label="Flow view">
            <button className={mode === 'plan' ? 'on' : ''} onClick={() => setMode('plan')} aria-pressed={mode === 'plan'}>Plan</button>
            <button className={mode === 'actual' ? 'on' : ''} onClick={() => setMode('actual')} aria-pressed={mode === 'actual'}>This month</button>
          </div>
          {compact && <Link className="btn" to="/budget">Open budget</Link>}
        </div>
      </div>
      <BudgetFlow nodes={flow.nodes} links={flow.links} compact={compact} />
    </div>
  );
}
