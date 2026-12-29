import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  FEE_INFO, FREQUENCY_LABEL, TRANSACTION_LABEL, addDays, creditCardStatus, dailyInterest, effectiveRatePpm, feeFieldsFor,
  formatDate, formatMoney, formatRate, addMonths, gainBreakdown, interestNext12Months, monthsUntil, payoffWithPayment, requiredMonthlyPayment, todayISO, toMonthly,
  type AccountDetailDTO, type AccountTypeDTO, type EmployerMatch, type TransactionKind } from '@pfa/core';
import { kindOf, ordinal } from '../lib/accountKinds';
import { ApiError, api } from '../lib/api';
import { useAccount, useAccountRows, useAccountTypes, useRecurring, useWrite } from '../lib/data';
import { loanPayments } from '../lib/loans';
import { CATEGORY_COLOR, relativeAge } from '../lib/format';
import { BalanceChart } from '../charts/BalanceChart';
import { AccountForm } from '../components/AccountForm';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { MoneyInput } from '../components/MoneyInput';
import { ErrorState, Loading } from '../components/States';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { AccountGlyph, InstitutionBadge } from '../components/Glyph';
import { useAddTransaction } from '../components/TransactionDialog';
import { CreditLimitCard } from '../components/CreditLimits';
import { PendingCard, PendingLine, ReconcileDialog } from '../components/Pending';

const SOURCE_LABEL = { manual: 'Manual', bulk: 'Monthly update', opening: 'Opening balance', transaction: 'From transaction', import: 'Import', ledger: 'Calculated' };

export function AccountDetail() {
  const { id = '' } = useParams();
  const q = useAccount(id);
  const types = useAccountTypes();
  const nav = useNavigate();
  const toast = useToast();
  const [dialog, setDialog] = useState<'balance' | 'txn' | 'contrib' | 'edit' | 'delete' | null>(null);
  const [snapToDelete, setSnapToDelete] = useState<string | null>(null);
  const dup = useWrite(() => api.duplicateAccount(id));
  const del = useWrite(() => api.deleteAccount(id));
  const delSnap = useWrite((sid: string) => api.deleteSnapshot(sid));
  const delTxn = useWrite((tid: string) => api.deleteTransaction(tid));

  if (q.error) {
    if (q.error instanceof ApiError && q.error.status === 404) return <div className="empty"><h2>Account not found</h2><Link to="/accounts">Back to accounts</Link></div>;
    return <ErrorState error={q.error} />;
  }
  if (!q.data || !types.data) return <Loading />;
  const a = q.data;
  const type = types.data.find((t) => t.id === a.typeId)!;
  const k = kindOf(type);
  const isDebt = k.isDebt;
  const addTxn = useAddTransaction();
  // Balances you entered (the calculated in-between days are only for the chart).
  const entered = a.snapshots.filter((s) => !s.derived);
  const age = relativeAge(a.balanceAsOf);
  const perDay = isDebt ? dailyInterest(a.balanceCents, effectiveRatePpm(a.ratePpm, a.promoRatePpm, a.promoEndsOn, todayISO()), type.dayCount) : 0;

  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/accounts" className="small row" style={{ gap: 4, marginBottom: 8 }}><Icon name="back" size={14} /> Accounts</Link>
          <div className="row" style={{ gap: 14, alignItems: 'center' }}>
            <AccountGlyph account={{ icon: a.icon, type }} size={52} />
            <div>
              <h1 style={{ margin: 0 }}>{a.name}</h1>
              <p className="row" style={{ gap: 8, margin: '4px 0 0' }}>
                <span className="dot" style={{ background: CATEGORY_COLOR[type.category] }} />
                {type.label}
                {a.institution && <span className="row" style={{ gap: 6 }}>· <InstitutionBadge name={a.institution} size={18} />{a.institution}</span>}
              </p>
            </div>
          </div>
        </div>
        <div className="row">
          {isDebt
            ? <button className="primary" onClick={() => addTxn({ mode: 'pay', toAccountId: a.id })}>💳 Pay {k.isCard ? 'card' : 'loan'}</button>
            : type.category === 'cash' ? <button className="primary" onClick={() => addTxn({ mode: 'spent', accountId: a.id })}><Icon name="plus" size={16} /> Add transaction</button> : null}
          <Link className="btn" to={`/activity?account=${a.id}`}>Transactions</Link>
          <button onClick={() => setDialog('edit')}><Icon name="edit" size={16} /> Edit</button>
          <button onClick={() => dup.mutate(undefined, { onSuccess: (n) => { toast(`Created ${n.name}`); nav(`/accounts/${n.id}`); } })}><Icon name="copy" size={16} /> Duplicate</button>
          <button className="danger" onClick={() => setDialog('delete')}><Icon name="trash" size={16} /> Delete</button>
        </div>
      </div>

      <div className="stack">
        {k.isCard ? <CardPanel a={a} perDay={perDay} /> : k.contributions ? <InvestmentKpis a={a} rateKind={type.rateKind} /> : (
        <div className="grid grid-kpi">
          <div className="card kpi">
            <div className="k-label">{isDebt ? 'Amount owed' : 'Balance'}</div>
            <div className="k-value">{formatMoney(a.balanceCents)}</div>
            <div className="k-sub">{a.pendingCount ? <PendingLine a={a} className="" /> : <span className={`tag ${age.tone}`}>{age.text}</span>}</div>
          </div>
          <div className="card kpi">
            <div className="k-label">{type.rateKind === 'apy' ? 'APY' : 'Interest rate'}</div>
            <div className="k-value">{formatRate(a.ratePpm)}</div>
            <div className="k-sub">{isDebt ? `${type.dayCount}-day year` : 'Stated by your bank'}</div>
          </div>
          {isDebt ? (
            <>
              <div className="card kpi"><div className="k-label">Interest per day</div><div className="k-value">{formatMoney(Math.round(perDay * 100) / 100, { decimals: 2 })}</div><div className="k-sub">{formatMoney(perDay * 30.44, { decimals: 0 })} a month</div></div>
              <div className="card kpi"><div className="k-label">Interest per year</div><div className="k-value">{formatMoney(perDay * type.dayCount, { decimals: 0 })}</div><div className="k-sub">At today's balance</div></div>
            </>
          ) : (
            <>
              <div className="card kpi"><div className="k-label">You add</div><div className="k-value">{formatMoney(a.contributionCents)}</div><div className="k-sub">{FREQUENCY_LABEL[a.contributionFrequency]}{a.contributionCents ? ` · ${formatMoney(toMonthly(a.contributionCents, a.contributionFrequency))}/mo` : ''}</div></div>
              <div className="card kpi"><div className="k-label">Interest per year</div><div className="k-value">{formatMoney(Math.round(a.balanceCents * (a.ratePpm ?? 0) / 1e6), { decimals: 0 })}</div><div className="k-sub">At today's balance and APY</div></div>
            </>
          )}
        </div>
        )}

        {!k.contributions && (type.category === 'cash' || isDebt) && <PendingCard a={a} isDebt={isDebt} />}

        {(k.isCard || a.limits.length > 0) && <CreditLimitCard a={a} />}

        {(isDebt || feeFieldsFor(type).length > 0) && (
          <div className="grid grid-2" style={{ alignItems: 'start' }}>
            {isDebt ? <PayoffPlan a={a} onEdit={() => setDialog('edit')} /> : <div />}
            {feeFieldsFor(type).length > 0 && <FeesCard a={a} type={type} onEdit={() => setDialog('edit')} />}
          </div>
        )}

        <div className="card">
          <div className="card-head">
            <h2>Balance history</h2>
            <div className="row">
              {k.contributions ? (
                <>
                  <button onClick={() => setDialog('contrib')}><Icon name="plus" size={16} /> Log contribution</button>
                  <button className="ghost" onClick={() => setDialog('txn')}>Withdrawal, dividend or fee</button>
                </>
              ) : <button className="ghost" onClick={() => setDialog('txn')}>Log fee or interest</button>}
              <button className="primary" onClick={() => setDialog('balance')}><Icon name="refresh" size={16} /> Update balance</button>
            </div>
          </div>
          <BalanceChart snapshots={a.snapshots} color={CATEGORY_COLOR[type.category]} showBasis={k.contributions} valueLabel={k.contributions ? 'Value' : 'Balance'} />
        </div>

        <div className="grid grid-2" style={{ alignItems: 'start' }}>
          <div className="card" style={{ padding: 0 }}>
            <div className="card-head" style={{ padding: '18px 20px 0' }}><h2>Balance entries</h2><span className="small muted">{entered.length} entered</span></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>Source</th>{k.contributions && <th className="r">Put in</th>}<th className="r">{k.contributions ? 'Value' : 'Balance'}</th><th /></tr></thead>
                <tbody>
                  {entered.map((s, i) => (
                    <tr key={s.id}>
                      <td>{formatDate(s.asOf)}{i === 0 && <span className="tag good" style={{ marginLeft: 8 }}>Current</span>}</td>
                      <td className="muted small">{SOURCE_LABEL[s.source]}{s.note ? ` · ${s.note}` : ''}</td>
                      {k.contributions && <td className="r num muted">{s.contributedCents == null && s.employerContributedCents == null ? '—' : formatMoney((s.contributedCents ?? 0) + (s.employerContributedCents ?? 0))}</td>}
                      <td className="r num">{formatMoney(s.balanceCents)}</td>
                      <td className="r"><button className="icon ghost danger" aria-label="Delete entry" title="Delete this entry" onClick={() => setSnapToDelete(s.id)}><Icon name="trash" size={15} /></button></td>
                    </tr>
                  ))}
                  {!entered.length && <tr><td colSpan={5} className="muted">No balances yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
          {(k.contributions || a.transactions.length > 0) && <div className="card" style={{ padding: 0 }}>
            <div className="card-head" style={{ padding: '18px 20px 0' }}><h2>{k.contributions ? 'Contributions & activity' : 'Fees, interest & older entries'}</h2></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Date</th><th>Type</th><th className="r">Amount</th><th /></tr></thead>
                <tbody>
                  {a.transactions.map((t) => (
                    <tr key={t.id}>
                      <td className="nowrap">{formatDate(t.occurredOn, 'short')}</td>
                      <td className="small">{TRANSACTION_LABEL[t.kind]}{t.note ? <span className="muted"> · {t.note}</span> : null}</td>
                      <td className="r num">{formatMoney(t.amountCents)}</td>
                      <td className="r"><button className="icon ghost danger" aria-label="Delete transaction" onClick={() => delTxn.mutate(t.id)}><Icon name="trash" size={15} /></button></td>
                    </tr>
                  ))}
                  {!a.transactions.length && <tr><td colSpan={4} className="muted small">No contributions logged yet. Use “Log contribution” after each paycheck, or just update the value from your statement.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>}
        </div>
        {a.notes && <div className="card"><h3 style={{ marginBottom: 6 }}>Notes</h3><div style={{ whiteSpace: 'pre-wrap', color: 'var(--ink-2)' }}>{a.notes}</div></div>}
      </div>

      {dialog === 'balance' && !k.contributions && (type.category === 'cash' || isDebt) && <ReconcileDialog a={a} isDebt={isDebt} onClose={() => setDialog(null)} />}
      {dialog === 'balance' && (k.contributions || !(type.category === 'cash' || isDebt)) && <BalanceDialog a={a} contributions={k.contributions} employer={k.employer} isCard={k.isCard} onClose={() => setDialog(null)} />}
      {dialog === 'txn' && <TxnDialog accountId={a.id} isDebt={isDebt} kinds={k.contributions ? ['withdrawal', 'interest', 'fee'] : ['fee', 'interest']} onClose={() => setDialog(null)} />}
      {dialog === 'contrib' && <ContributionDialog a={a} employer={k.employer} onClose={() => setDialog(null)} />}
      {dialog === 'edit' && <AccountForm open onClose={() => setDialog(null)} types={types.data} account={a} />}
      <ConfirmDialog
        open={!!snapToDelete} title="Delete this balance entry?" busy={delSnap.isPending} onClose={() => setSnapToDelete(null)}
        message="Use this only to remove a mistake. The account's current balance becomes the next most recent entry."
        onConfirm={() => snapToDelete && delSnap.mutate(snapToDelete, { onSuccess: () => { toast('Entry deleted'); setSnapToDelete(null); } })}
      />
      <ConfirmDialog
        open={dialog === 'delete'} title="Delete account?" busy={del.isPending} onClose={() => setDialog(null)}
        message={<>This permanently deletes <b>{a.name}</b>, its {a.snapshots.length} balance entries and {a.transactions.length} transactions.</>}
        onConfirm={() => del.mutate(undefined, { onSuccess: () => { toast('Account deleted'); nav('/accounts'); } })}
      />
    </>
  );
}

function BalanceDialog({ a, contributions, employer, isCard, onClose }: {
  a: AccountDetailDTO; contributions: boolean; employer: boolean; isCard: boolean; onClose: () => void;
}) {
  const [v, setV] = useState<number | null>(a.balanceCents);
  const [you, setYou] = useState<number | null>(a.contributedCents);
  const [emp, setEmp] = useState<number | null>(a.employerContributedCents);
  const [asOf, setAsOf] = useState(todayISO());
  const [note, setNote] = useState('');
  const toast = useToast();
  const save = useWrite(() => api.addSnapshot(a.id, {
    asOf, balanceCents: v ?? 0, note: note.trim() || null,
    ...(contributions ? { contributedCents: you, employerContributedCents: employer ? emp : null } : {}),
  }));
  const submit = () => v != null && save.mutate(undefined, { onSuccess: () => { toast('Balance updated'); onClose(); } });
  return (
    <Dialog open title="Update balance" onClose={onClose} footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={v == null || v < 0 || save.isPending} onClick={submit}>Save</button></>}>
      <div className="form-grid">
        {save.error && <div className="error-box full">{(save.error as Error).message}</div>}
        <label className="field">{contributions ? 'Current value' : isCard ? 'Current balance' : 'New balance'}<MoneyInput value={v} onChange={setV} autoFocus onEnter={submit} /></label>
        <label className="field">As of<input type="date" value={asOf} max={todayISO()} onChange={(e) => setAsOf(e.target.value)} /></label>
        {contributions && (
          <>
            <label className="field">{employer ? 'Your contributions to date' : 'Amount put in to date'}<MoneyInput value={you} onChange={setYou} /></label>
            {employer ? <label className="field">Employer contributions to date<MoneyInput value={emp} onChange={setEmp} /></label> : <div />}
          </>
        )}
        <label className="field full">Note <span className="hint">Optional</span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
        <p className="small muted full" style={{ margin: 0 }}>Was {formatMoney(a.balanceCents)}. The old entry stays in history.</p>
      </div>
    </Dialog>
  );
}

function InvestmentKpis({ a, rateKind }: { a: AccountDetailDTO; rateKind: string }) {
  const g = gainBreakdown(a.balanceCents, a.contributedCents, a.employerContributedCents);
  const age = relativeAge(a.balanceAsOf);
  const tone = g && g.gainCents < 0 ? 'gain-neg' : 'gain-pos';
  return (
    <div className="grid grid-kpi">
      <div className="card kpi">
        <div className="k-label">Current value</div>
        <div className="k-value">{formatMoney(a.balanceCents)}</div>
        <div className="k-sub"><span className={`tag ${age.tone}`}>{age.text}</span></div>
      </div>
      <div className="card kpi">
        <div className="k-label">Money put in</div>
        <div className="k-value">{g ? formatMoney(g.totalInCents) : '—'}</div>
        <div className="k-sub">
          {!g ? 'Add it with Update balance' : g.employerCents > 0 ? `You ${formatMoney(g.yourCents, { decimals: 0 })} · employer ${formatMoney(g.employerCents, { decimals: 0 })}` : 'Your deposits, net of withdrawals'}
        </div>
      </div>
      <div className="card kpi">
        <div className="k-label">Gain</div>
        <div className={`k-value ${g ? tone : ''}`}>{g ? formatMoney(g.gainCents, { sign: true }) : '—'}</div>
        <div className={`k-sub ${g ? tone : ''}`}>{g?.gainPct != null ? `${g.gainPct >= 0 ? '+' : ''}${(g.gainPct * 100).toFixed(2)}% on money put in` : 'Value minus money put in'}</div>
      </div>
      <div className="card kpi">
        <div className="k-label">{rateKind === 'apy' ? 'APY' : 'Assumed return'} {rateKind === 'expected_return' && <span className="tag est">Estimate</span>}</div>
        <div className="k-value">{formatRate(a.ratePpm)}</div>
        <div className="k-sub">
          {a.contributionCents ? `You add ${formatMoney(a.contributionCents, { decimals: 0 })} ${FREQUENCY_LABEL[a.contributionFrequency].toLowerCase()}` : 'Used for projections'}
          {a.employerContributionCents ? ` + ${formatMoney(a.employerContributionCents, { decimals: 0 })} employer` : ''}
        </div>
      </div>
    </div>
  );
}

const BAND = {
  excellent: { tag: 'good', label: 'Excellent', color: 'var(--good)' },
  good: { tag: 'good', label: 'Good', color: 'var(--good)' },
  fair: { tag: 'warn', label: 'Fair', color: 'var(--warn)' },
  high: { tag: 'bad', label: 'High', color: 'var(--bad)' },
} as const;

function CardPanel({ a, perDay }: { a: AccountDetailDTO; perDay: number }) {
  const c = creditCardStatus({ balanceCents: a.balanceCents, limitCents: a.creditLimitCents ?? 0, statementDay: a.statementDay, dueDay: a.dueDay, today: todayISO() });
  const age = relativeAge(a.balanceAsOf);
  const band = c ? BAND[c.band] : null;
  const days = (n: number | null) => (n == null ? '' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`);
  return (
    <>
      <div className="grid grid-kpi">
        <div className="card kpi">
          <div className="k-label">Current balance</div>
          <div className="k-value">{formatMoney(a.balanceCents)}</div>
          <div className="k-sub">{a.pendingCount ? <PendingLine a={a} className="" /> : <span className={`tag ${age.tone}`}>{age.text}</span>}</div>
        </div>
        <div className="card kpi">
          <div className="k-label">Credit used {band && <span className={`tag ${band.tag}`}>{band.label}</span>}</div>
          <div className="k-value">{c ? `${(c.utilization * 100).toFixed(1)}%` : '—'}</div>
          {c ? (
            <div className="meter" aria-hidden="true">
              <span style={{ width: `${Math.min(100, c.utilization * 100)}%`, background: band!.color }} />
              <i className="mark" style={{ left: '10%' }} /><i className="mark" style={{ left: '30%' }} />
            </div>
          ) : <div className="k-sub">Add your credit limit with Edit</div>}
          {c && <div className="k-sub" style={{ marginTop: 6 }}>{formatMoney(c.availableCents, { decimals: 0 })} available of {formatMoney(c.limitCents, { decimals: 0 })}</div>}
        </div>
        <div className="card kpi">
          <div className="k-label">Statement closes</div>
          <div className="k-value">{c?.nextStatement ? formatDate(c.nextStatement, 'short') : '—'}</div>
          <div className="k-sub">{c?.nextStatement ? `${days(c.daysToStatement)} · every ${ordinal(a.statementDay!)}` : 'Add the closing day with Edit'}</div>
        </div>
        <div className="card kpi">
          <div className="k-label">Payment due</div>
          <div className="k-value">{c?.nextDue ? formatDate(c.nextDue, 'short') : '—'}</div>
          <div className="k-sub">{c?.nextDue ? `${days(c.daysToDue)} · every ${ordinal(a.dueDay!)}` : 'Add the due day with Edit'}{perDay > 0 ? ` · ${formatMoney(Math.round(perDay))}/day if carried` : ''}</div>
        </div>
      </div>
      {a.promoEndsOn && <PromoBanner a={a} />}
      {c && (
        <div className="card">
          <div className="card-head"><h2>Best time to pay</h2></div>
          <div className="guide">
            <div className="step"><span className="n">1</span><div>
              <b>Before the statement closes{c.nextStatement ? ` (${formatDate(c.nextStatement, 'short')})` : ''}:</b>{' '}
              {c.payForUnder10Cents > 0
                ? <>pay <b className="mono">{formatMoney(c.payForUnder10Cents)}</b> to report under 10% of your limit{c.payForUnder30Cents > 0 ? <>, or at least <b className="mono">{formatMoney(c.payForUnder30Cents)}</b> to get under 30%</> : ''}.</>
                : <>you're already under 10% of your limit, which is the best range for your score.</>}
              {' '}The balance on the closing date is what issuers usually report to the credit bureaus.
            </div></div>
            <div className="step"><span className="n">2</span><div>
              <b>By the due date{c.nextDue ? ` (${formatDate(c.nextDue, 'short')})` : ''}:</b> pay the full statement balance to avoid interest, and never less than the minimum. One late payment hurts more than high utilization.
            </div></div>
          </div>
        </div>
      )}
    </>
  );
}

function TxnDialog({ accountId, isDebt, kinds, onClose }: { accountId: string; isDebt: boolean; kinds: TransactionKind[]; onClose: () => void }) {
  const [kind, setKind] = useState<TransactionKind>(kinds[0]!);
  const [amount, setAmount] = useState<number | null>(null);
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [apply, setApply] = useState(true);
  const toast = useToast();
  const save = useWrite(() => api.addTransaction(accountId, { kind, amountCents: amount ?? 0, occurredOn: date, note: note.trim() || null, applyToBalance: apply }));
  const ok = amount != null && amount > 0;
  return (
    <Dialog open title={kinds.includes('withdrawal') ? 'Log withdrawal, dividend or fee' : 'Log fee or interest'} onClose={onClose} footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={!ok || save.isPending} onClick={() => save.mutate(undefined, { onSuccess: () => { toast('Logged'); onClose(); } })}>Save</button></>}>
      <div className="form-grid">
        {save.error && <div className="error-box full">{(save.error as Error).message}</div>}
        <label className="field">Type
          <select value={kind} onChange={(e) => setKind(e.target.value as TransactionKind)}>
            {kinds.map((k) => <option key={k} value={k}>{isDebt && k === 'withdrawal' ? 'New borrowing' : TRANSACTION_LABEL[k]}</option>)}
          </select>
        </label>
        <label className="field">Amount<MoneyInput value={amount} onChange={setAmount} autoFocus /></label>
        <label className="field">Date<input type="date" value={date} max={todayISO()} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="field">Note <span className="hint">Optional</span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></label>
        <label className="full row" style={{ gap: 8, fontSize: 14 }}>
          <input type="checkbox" checked={apply} onChange={(e) => setApply(e.target.checked)} style={{ width: 18, minHeight: 18 }} />
          Also adjust the balance by this amount
        </label>
      </div>
    </Dialog>
  );
}

/**
 * A 401k/IRA contribution, entered by hand (your paycheck is already take-home, so nothing here is automatic).
 * If your employer matches what you put in (you contribute at least the match minimum), their part
 * is filled in for you; otherwise you enter both.
 */
function ContributionDialog({ a, employer, onClose }: { a: AccountDetailDTO; employer: boolean; onClose: () => void }) {
  const [you, setYou] = useState<number | null>(a.contributionCents || null);
  const [match, setMatch] = useState<EmployerMatch>(employer ? a.employerMatch ?? 'match' : 'none');
  const [emp, setEmp] = useState<number | null>(a.employerContributionCents || null);
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const toast = useToast();
  const empCents = match === 'match' ? you ?? 0 : match === 'custom' ? emp ?? 0 : 0;
  const total = (you ?? 0) + empCents;
  const minDate = a.balanceAsOf ?? undefined;
  const save = useWrite(() => api.addContribution(a.id, { occurredOn: date, youCents: you ?? 0, employerCents: empCents, employerMatch: employer ? match : null, note: note.trim() || null }));
  const submit = () => total > 0 && save.mutate(undefined, { onSuccess: () => { toast(`Logged ${formatMoney(total)} into ${a.name}`); onClose(); } });
  return (
    <Dialog open title="Log contribution" onClose={onClose}
      footer={<><button onClick={onClose}>Cancel</button><button className="primary" disabled={total <= 0 || save.isPending} onClick={submit}>Save</button></>}>
      <div className="form-grid">
        {save.error && <div className="error-box full">{(save.error as Error).message}</div>}
        <label className="field">You put in<MoneyInput value={you} onChange={setYou} autoFocus onEnter={submit} /></label>
        <label className="field">Date<input type="date" value={date} min={minDate} max={todayISO()} onChange={(e) => setDate(e.target.value)} /></label>
        {employer && (
          <div className="full">
            <div className="small" style={{ marginBottom: 6, color: 'var(--ink-2)' }}>Your employer</div>
            <div className="match-opts">
              <label className={`match-opt ${match === 'match' ? 'on' : ''}`}>
                <input type="radio" name="match" checked={match === 'match'} onChange={() => setMatch('match')} />
                <span><b>Matches me exactly</b><span className="small muted">I put in at least the minimum for the full match (e.g. 6%), so they put in the same amount</span></span>
              </label>
              <label className={`match-opt ${match === 'custom' ? 'on' : ''}`}>
                <input type="radio" name="match" checked={match === 'custom'} onChange={() => setMatch('custom')} />
                <span><b>A different amount</b><span className="small muted">I'll enter what they put in (check your pay stub or 401k site)</span></span>
              </label>
              <label className={`match-opt ${match === 'none' ? 'on' : ''}`}>
                <input type="radio" name="match" checked={match === 'none'} onChange={() => setMatch('none')} />
                <span><b>Nothing this time</b><span className="small muted">Only my own money</span></span>
              </label>
            </div>
          </div>
        )}
        {match === 'custom' && <label className="field">Employer put in<MoneyInput value={emp} onChange={setEmp} /></label>}
        <label className={`field ${match === 'custom' ? '' : 'full'}`}>Note <span className="hint">Optional</span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="e.g. Dec 4 paycheck" /></label>
        <div className="full recon-sum">
          <div><span className="muted">You</span><b className="mono">{formatMoney(you ?? 0)}</b></div>
          {employer && <div><span className="muted">Employer{match === 'match' ? ' (match)' : ''}</span><b className="mono">{formatMoney(empCents)}</b></div>}
          <div><span className="muted">{a.name} goes</span><b className="mono">{formatMoney(a.balanceCents)} → {formatMoney(a.balanceCents + total)}</b></div>
        </div>
        <p className="small muted full" style={{ margin: 0 }}>Your take-home pay already has this taken out, so it doesn't change your checking balance. When your statement comes, “Update balance” sets the real value including market changes.</p>
      </div>
    </Dialog>
  );
}

function PromoBanner({ a }: { a: AccountDetailDTO }) {
  const today = todayISO();
  const ends = a.promoEndsOn!;
  const active = today <= ends;
  const months = monthsUntil(today, ends);
  const plan = requiredMonthlyPayment({ balanceCents: a.balanceCents, aprPpm: a.promoRatePpm ?? 0, months });
  return (
    <div className={`banner ${active ? 'info' : ''}`}>
      {active ? (
        <>
          <b>{formatRate(a.promoRatePpm)} intro APR until {formatDate(ends)}</b>
          <span>{months} month{months === 1 ? '' : 's'} left. Pay <b className="mono">{formatMoney(plan.paymentCents)}</b>/month to clear {formatMoney(a.balanceCents, { decimals: 0 })} before it ends.
          After that, the regular {formatRate(a.ratePpm)} APR applies to anything left.</span>
        </>
      ) : (
        <><b>Your promo rate ended {formatDate(ends)}.</b><span>The regular {formatRate(a.ratePpm)} APR now applies.</span></>
      )}
    </div>
  );
}

/**
 * Two questions: when will this be gone at what I actually pay (from the linked bill or the payment
 * entered), and what would it take to hit my target date?
 */
function PayoffPlan({ a, onEdit }: { a: AccountDetailDTO; onEdit: () => void }) {
  const today = todayISO();
  const { rows } = useAccountRows();
  const bills = useRecurring();
  const pay = loanPayments(rows ?? [], bills.data ?? []).get(a.id);
  const rate = effectiveRatePpm(a.ratePpm, a.promoRatePpm, a.promoEndsOn, today);
  const proj = pay ? payoffWithPayment(a.balanceCents, rate, pay.cents) : null;
  const done = proj?.months != null ? addMonths(today, proj.months) : null;
  const months = a.payoffTargetOn ? monthsUntil(today, a.payoffTargetOn) : 0;
  const promoMonths = a.promoEndsOn && a.promoRatePpm != null ? Math.min(months, monthsUntil(today, a.promoEndsOn)) : 0;
  const need = a.payoffTargetOn ? requiredMonthlyPayment({ balanceCents: a.balanceCents, aprPpm: a.ratePpm ?? 0, months, promoPpm: a.promoRatePpm, promoMonths }) : null;
  const gap = need && pay ? pay.cents - need.paymentCents : null;
  const early = done && a.payoffTargetOn ? monthsUntil(done, a.payoffTargetOn) : 0;
  const lateBy = done && a.payoffTargetOn && done > a.payoffTargetOn ? monthsUntil(a.payoffTargetOn, done) : 0;
  const big = { fontSize: 22, fontWeight: 600 } as const;
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Payoff plan</h2><span className="small muted">{a.payoffTargetOn ? `Target ${formatDate(a.payoffTargetOn)}${a.payoffTargetOn < today ? ' (passed)' : ` · ${months} months away`}` : 'No target date set'}</span></div>
        <button className="ghost small" onClick={onEdit}>{a.payoffTargetOn ? 'Change date' : 'Set a target date'}</button>
      </div>
      {pay ? (
        <div className="grid grid-halves">
          <div>
            <div className="small muted">You pay</div>
            <div className="mono" style={big}>{formatMoney(pay.cents)}<span className="small muted">/mo</span></div>
            <div className="small muted">{pay.source === 'bill' ? `From your ${pay.billName} bill${pay.sharedWith && pay.sharedWith > 1 ? ` (this loan's share of ${pay.sharedWith})` : ''}` : 'Monthly payment you entered'}</div>
          </div>
          <div>
            <div className="small muted">Paid off</div>
            <div className="mono" style={big}>{done ? formatDate(done, 'short') + ' ' + done.slice(0, 4) : 'Never'}</div>
            <div className="small muted">{done ? `Interest along the way ${formatMoney(proj!.totalInterestCents, { decimals: 0 })}` : "This payment doesn't cover the monthly interest"}</div>
          </div>
        </div>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          No payment linked yet. On <Link to="/cash-flow">Income &amp; Bills</Link>, open the bill you pay this with and pick this loan under <b>Pays down</b>, or enter a monthly payment with Edit.
        </p>
      )}
      {need && a.payoffTargetOn && a.payoffTargetOn >= today && (
        <div className={`banner ${gap != null && gap < 0 ? '' : 'info'}`} style={{ marginTop: 14 }}>
          <span>
            To be done by {formatDate(a.payoffTargetOn)}: <b className="mono">{formatMoney(need.paymentCents)}/mo</b>.{' '}
            {gap == null ? null : gap >= 0
              ? <>You're paying <b>{formatMoney(gap)}</b> more than that{early > 0 ? `, so you'll finish about ${early} month${early === 1 ? '' : 's'} early` : ''}. 🎉</>
              : <>You're <b>{formatMoney(-gap)}/mo short</b>{lateBy ? `, about ${lateBy} month${lateBy === 1 ? '' : 's'} late` : ''}.</>}
          </span>
        </div>
      )}
      <p className="small muted" style={{ margin: '12px 0 0' }}>
        Estimate using monthly interest at {formatRate(rate)}{promoMonths ? ` (${formatRate(a.promoRatePpm)} for the first ${promoMonths} months)` : ''}. Your servicer's payoff quote is exact.
      </p>
    </div>
  );
}

function FeesCard({ a, type, onEdit }: { a: AccountDetailDTO; type: AccountTypeDTO; onEdit: () => void }) {
  const fields = feeFieldsFor(type);
  const today = todayISO();
  const isDebt = type.class === 'liability';
  const interest = isDebt ? interestNext12Months({ balanceCents: a.balanceCents, aprPpm: a.ratePpm ?? 0, promoPpm: a.promoRatePpm, promoEndsOn: a.promoEndsOn, today }) : 0;
  const recurring = (a.annualFeeCents ?? 0) + (a.monthlyFeeCents ?? 0) * 12;
  const yearAgo = addDays(today, -365);
  const feesPaid = a.transactions.filter((t) => t.kind === 'fee' && t.occurredOn > yearAgo).reduce((s, t) => s + t.amountCents, 0);
  return (
    <div className="card">
      <div className="card-head">
        <div><h2>Fees & yearly cost</h2>{!a.feesReviewedOn && <span className="tag warn">Not checked yet</span>}</div>
        <button className="ghost small" onClick={onEdit}>{a.feesReviewedOn ? 'Edit' : 'Check fees'}</button>
      </div>
      <table>
        <tbody>
          {fields.map((f) => {
            const v = a[f];
            return (
              <tr key={f}>
                <td>{FEE_INFO[f].label}{!FEE_INFO[f].recurring && <span className="small muted"> · if triggered</span>}</td>
                <td className="r num">{v == null ? <span className="tag warn">Unknown</span> : v === 0 ? 'None' : formatMoney(v)}</td>
              </tr>
            );
          })}
          <tr>
            <td><b>{isDebt ? 'Cost over the next year' : 'Fees over the next year'}</b><div className="small muted">{isDebt ? `Interest ${formatMoney(interest, { decimals: 0 })} at today's balance + recurring fees` : 'Recurring fees only'}</div></td>
            <td className="r num"><b>{formatMoney(interest + recurring, { decimals: 0 })}</b></td>
          </tr>
          <tr>
            <td>Fees you've logged, last 12 months<div className="small muted">Log one with “Log fee or interest” under Balance history</div></td>
            <td className={`r num ${feesPaid ? 'gain-neg' : ''}`}>{formatMoney(feesPaid)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

