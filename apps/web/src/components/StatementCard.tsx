import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  formatDate, formatMoney, guessCategory, parseMoney, parseStatement, percentToPpm,
  type AccountTypeDTO, type CategoryDTO, type StatementFindings, type StatementKind,
} from '@pfa/core';
import { api, ApiError } from '../lib/api';
import { PdfPasswordError, readPdfLines } from '../lib/fileReaders';
import type { AccountRow } from '../lib/data';
import { useQueryClient } from '@tanstack/react-query';
import { Icon } from './Icon';

const KIND_LABEL: Record<StatementKind, string> = {
  credit_card: 'Credit card statement', loan: 'Loan statement', bank: 'Bank statement', investment: 'Investment statement', unknown: 'Statement',
};

type State =
  | { s: 'reading' }
  | { s: 'password'; incorrect: boolean }
  | { s: 'error'; message: string }
  | { s: 'ready'; f: StatementFindings }
  | { s: 'saved'; summary: string; accountId: string };

/** Text fields the user can correct before saving. */
interface Edits {
  balance: string; statementDate: string; minPayment: string; dueDate: string; rate: string; limit: string;
  lateFee: string; annualFee: string; overdraftFee: string; monthlyFee: string;
}

const centsText = (c: number | null | undefined) => (c == null ? '' : (c / 100).toFixed(2));
const pctText = (ppm: number | null | undefined) => (ppm == null ? '' : String(Math.round(ppm / 100) / 100));

/**
 * One PDF statement: read on this computer, show what was found next to where it was found,
 * let the user correct it, then save to an existing or new account. Nothing is saved until they confirm.
 */
export function StatementCard({ file, accounts, types, categories, onRemove }: {
  file: File; accounts: AccountRow[]; types: AccountTypeDTO[]; categories: CategoryDTO[]; onRemove: () => void;
}) {
  const [state, setState] = useState<State>({ s: 'reading' });
  const [password, setPassword] = useState('');

  const read = async (pw?: string) => {
    setState({ s: 'reading' });
    try {
      const { lines } = await readPdfLines(file, pw);
      setState({ s: 'ready', f: parseStatement(lines) });
    } catch (e) {
      if (e instanceof PdfPasswordError) setState({ s: 'password', incorrect: e.incorrect });
      else setState({ s: 'error', message: 'This file couldn’t be opened as a PDF. It may be damaged, or not really a PDF.' });
    }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void read(); }, [file]);

  return (
    <div className="card stmt">
      <div className="stmt-head">
        <span className="stmt-file"><Icon name="receipt" size={18} /></span>
        <div style={{ minWidth: 0 }}>
          <b className="stmt-name">{file.name}</b>
          <div className="small muted">
            {state.s === 'ready' ? <Summary f={state.f} /> : state.s === 'reading' ? 'Reading on this computer…' : state.s === 'saved' ? 'Saved' : ' '}
          </div>
        </div>
        <span className="spacer" />
        <button className="icon ghost" onClick={onRemove} aria-label={`Remove ${file.name}`} title="Remove"><Icon name="close" size={16} /></button>
      </div>

      {state.s === 'password' && (
        <form className="row stmt-pw" onSubmit={(e) => { e.preventDefault(); void read(password); }}>
          <span className="small">{state.incorrect ? 'That password didn’t work. Try again:' : 'This PDF is password-protected. Enter its password to read it (it isn’t saved):'}</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="off" aria-label="PDF password" />
          <button className="primary" type="submit" disabled={!password}>Unlock</button>
        </form>
      )}
      {state.s === 'error' && <div className="error-box">{state.message}</div>}
      {state.s === 'ready' && state.f.looksScanned && (
        <div className="banner warn">
          This PDF is a picture of a statement (a scan or photo), so there’s no text to read. Download the statement from your bank’s website instead — those PDFs contain text — or type the numbers in.
        </div>
      )}
      {state.s === 'ready' && !state.f.looksScanned && (
        <Review f={state.f} accounts={accounts} types={types} categories={categories} fileName={file.name}
          onSaved={(summary, accountId) => setState({ s: 'saved', summary, accountId })} />
      )}
      {state.s === 'saved' && (
        <div className="banner info"><Icon name="refresh" size={16} /> <b>{state.summary}</b><span className="spacer" /><Link className="btn" to={`/accounts/${state.accountId}`}>Open account</Link></div>
      )}
    </div>
  );
}

function Summary({ f }: { f: StatementFindings }) {
  const bits = [KIND_LABEL[f.kind], f.institution?.value, f.last4 ? `••${f.last4.value}` : null, f.statementDate ? `ending ${formatDate(f.statementDate.value)}` : null].filter(Boolean);
  return <>{bits.join(' · ')}</>;
}

function Review({ f, accounts, types, categories, fileName, onSaved }: {
  f: StatementFindings; accounts: AccountRow[]; types: AccountTypeDTO[]; categories: CategoryDTO[]; fileName: string;
  onSaved: (summary: string, accountId: string) => void;
}) {
  const qc = useQueryClient();
  const typeFor = useMemo(() => suggestType(f, types), [f, types]);
  const match = useMemo(() => bestMatch(f, accounts), [f, accounts]);
  const [target, setTarget] = useState<string>(match?.id ?? 'new');
  const [typeId, setTypeId] = useState(typeFor?.id ?? types[0]?.id ?? '');
  const [name, setName] = useState(() => defaultName(f, typeFor));
  const [e, setE] = useState<Edits>(() => ({
    balance: centsText(f.balance?.value), statementDate: f.statementDate?.value ?? '', minPayment: centsText(f.minimumPayment?.value),
    dueDate: f.dueDate?.value ?? '', rate: pctText(f.rate?.value), limit: centsText(f.creditLimit?.value),
    lateFee: centsText(f.fees.late?.value), annualFee: centsText(f.fees.annual?.value), overdraftFee: centsText(f.fees.overdraft?.value), monthlyFee: centsText(f.fees.monthly?.value),
  }));
  const set = (k: keyof Edits) => (ev: React.ChangeEvent<HTMLInputElement>) => setE((x) => ({ ...x, [k]: ev.target.value }));

  const existing = accounts.find((a) => a.id === target);
  const type = existing?.type ?? types.find((t) => t.id === typeId);
  const isCard = type?.key === 'credit_card';
  const isDebt = type?.class === 'liability';

  const tracksSpending = f.kind === 'credit_card' || f.kind === 'bank';
  // Spending found in the statement, with a guessed category and a duplicate check against what's already logged.
  const catNames = categories.map((c) => c.name);
  const txns = useMemo(() => f.transactions.map((t, i) => ({ ...t, i, category: t.direction === 'out' ? guessCategory(t.description, catNames) ?? '' : '' })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [f, categories]);
  const range = txns.length ? { from: txns.reduce((m, t) => (t.date < m ? t.date : m), txns[0]!.date), to: txns.reduce((m, t) => (t.date > m ? t.date : m), txns[0]!.date) } : null;
  const [logged, setLogged] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!range) return;
    let live = true;
    api.expenses(range.from, range.to).then((rows) => { if (live) setLogged(new Set(rows.map((r) => `${r.occurredOn}|${r.amountCents}`))); }).catch(() => {});
    return () => { live = false; };
  }, [range?.from, range?.to]);
  const [picked, setPicked] = useState<Record<number, boolean>>({});
  const [cats, setCats] = useState<Record<number, string>>({});
  const isPicked = (t: (typeof txns)[number]) => picked[t.i] ?? (t.direction === 'out' && !logged.has(`${t.date}|${t.amountCents}`));
  const outs = txns.filter((t) => t.direction === 'out');
  const chosen = tracksSpending ? txns.filter(isPicked) : [];

  const problems: string[] = [];
  const money = (s: string, label: string) => { if (!s.trim()) return null; const v = parseMoney(s); if (v == null || v < 0) problems.push(`${label} isn’t a valid amount`); return v == null ? null : Math.abs(v); };
  const balance = money(e.balance, 'Balance');
  const minPayment = money(e.minPayment, 'Minimum payment');
  const limit = money(e.limit, 'Credit limit');
  const fees = { late: money(e.lateFee, 'Late fee'), annual: money(e.annualFee, 'Annual fee'), overdraft: money(e.overdraftFee, 'Overdraft fee'), monthly: money(e.monthlyFee, 'Monthly fee') };
  const rateNum = e.rate.trim() ? Number(e.rate.replace('%', '')) : null;
  if (rateNum != null && !(rateNum >= 0 && rateNum < 100)) problems.push('Rate should be between 0 and 100');
  if (e.statementDate && !/^\d{4}-\d{2}-\d{2}$/.test(e.statementDate)) problems.push('Statement date is not a date');
  if (target === 'new' && !name.trim()) problems.push('Give the new account a name');

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    if (problems.length) { setErr(problems[0]!); return; }
    setBusy(true); setErr(null);
    try {
      const asOf = e.statementDate || new Date().toISOString().slice(0, 10);
      const day = (iso: string) => (iso ? Number(iso.slice(8, 10)) : null);
      const details = {
        ...(rateNum != null && type?.rateKind !== 'none' ? { ratePpm: percentToPpm(rateNum) } : {}),
        ...(isCard && limit != null ? { creditLimitCents: limit } : {}),
        ...(isCard && e.statementDate ? { statementDay: day(e.statementDate) } : {}),
        ...(isDebt && e.dueDate ? { dueDay: day(e.dueDate) } : {}),
        ...(isDebt && minPayment != null ? { minPaymentCents: minPayment } : {}),
        ...(fees.late != null ? { lateFeeCents: fees.late } : {}),
        ...(fees.annual != null ? { annualFeeCents: fees.annual } : {}),
        ...(fees.overdraft != null ? { overdraftFeeCents: fees.overdraft } : {}),
        ...(fees.monthly != null ? { monthlyFeeCents: fees.monthly } : {}),
      };
      let accountId: string;
      const done: string[] = [];
      if (target === 'new') {
        // Created without a balance first; the statement balance is saved last (see below).
        const a = await api.createAccount({
          typeId, name: name.trim(), institution: f.institution?.value ?? null,
          notes: `Added from statement ${fileName}${f.last4 ? ` (account ending ${f.last4.value})` : ''}.`,
          ...details,
        });
        accountId = a.id;
        done.push(`Created ${name.trim()}`);
      } else {
        accountId = target;
        if (Object.keys(details).length) await api.updateAccount(target, details);
      }
      // Check again right before saving: another statement may have logged the same purchases meanwhile.
      // Rows the user ticked by hand are kept either way.
      let toLog = chosen;
      let skipped = 0;
      if (chosen.length && range) {
        const now = new Set((await api.expenses(range.from, range.to)).map((r) => `${r.occurredOn}|${r.amountCents}`));
        toLog = chosen.filter((t) => picked[t.i] === true || !now.has(`${t.date}|${t.amountCents}`));
        skipped = chosen.length - toLog.length;
      }
      if (toLog.length) {
        const r = await api.importExpenses({
          rows: toLog.map((t) => ({ occurredOn: t.date, amountCents: t.amountCents, category: (cats[t.i] ?? t.category) || null, merchant: t.description.slice(0, 120) })),
          createCategories: false,
          accountId,
        });
        done.push(`${r.imported} expense${r.imported === 1 ? '' : 's'} logged`);
      }
      if (skipped) done.push(`${skipped} already logged, skipped`);
      // The statement balance goes in last, so it already includes every purchase above (no double counting).
      if (balance != null) { await api.addSnapshot(accountId, { asOf, balanceCents: balance }); done.push(`Balance ${formatMoney(balance)} as of ${formatDate(asOf)}`); }
      else if (target !== 'new') done.push('Updated details');
      await qc.invalidateQueries();
      onSaved(done.join(' · '), accountId);
    } catch (x) {
      setErr(x instanceof ApiError ? x.message : 'Could not save. Is the app’s server running?');
    } finally { setBusy(false); }
  };

  const assetTypes = types.filter((t) => t.class === 'asset');
  const debtTypes = types.filter((t) => t.class === 'liability');

  return (
    <div className="stmt-body">
      <div className="banner info small stmt-note">
        <span>Read automatically — <b>check each number against your statement</b> before saving. Where a value was found, the line it came from is shown underneath. Blank means it wasn’t found.</span>
      </div>

      <div className="form-grid stmt-target">
        <label className="field">Save to
          <select value={target} onChange={(ev) => setTarget(ev.target.value)}>
            <option value="new">A new account</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.institution ? ` · ${a.institution}` : ''}{a.id === match?.id ? ' (likely match)' : ''}</option>)}
          </select>
        </label>
        {target === 'new' && (
          <>
            <label className="field">Type
              <select value={typeId} onChange={(ev) => setTypeId(ev.target.value)}>
                <optgroup label="Debt">{debtTypes.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>
                <optgroup label="Assets">{assetTypes.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>
              </select>
            </label>
            <label className="field">Name<input value={name} onChange={(ev) => setName(ev.target.value)} maxLength={80} /></label>
          </>
        )}
      </div>

      <div className="stmt-fields">
        <Field label={isDebt ? 'Balance owed' : 'Balance'} value={e.balance} onChange={set('balance')} found={f.balance} money />
        <Field label="Statement date" value={e.statementDate} onChange={set('statementDate')} found={f.statementDate} date />
        {isDebt && <Field label="Minimum payment" value={e.minPayment} onChange={set('minPayment')} found={f.minimumPayment} money />}
        {isDebt && <Field label="Due date" value={e.dueDate} onChange={set('dueDate')} found={f.dueDate} date hint="Saved as the monthly due day" />}
        {type?.rateKind !== 'none' && <Field label={isDebt ? 'APR / interest rate %' : 'APY %'} value={e.rate} onChange={set('rate')} found={f.rate} />}
        {isCard && <Field label="Credit limit" value={e.limit} onChange={set('limit')} found={f.creditLimit} money />}
        {(isCard || f.fees.late) && <Field label="Late fee" value={e.lateFee} onChange={set('lateFee')} found={f.fees.late} money />}
        {(isCard || f.fees.annual) && <Field label="Annual fee" value={e.annualFee} onChange={set('annualFee')} found={f.fees.annual} money />}
        {(f.kind === 'bank' || f.fees.overdraft) && <Field label="Overdraft fee" value={e.overdraftFee} onChange={set('overdraftFee')} found={f.fees.overdraft} money />}
        {(f.kind === 'bank' || f.fees.monthly) && <Field label="Monthly fee" value={e.monthlyFee} onChange={set('monthlyFee')} found={f.fees.monthly} money />}
      </div>

      {tracksSpending && outs.length > 0 && (
        <details className="stmt-txns" open>
          <summary><b>{outs.length} purchase{outs.length === 1 ? '' : 's'} found</b> <span className="muted small">· {chosen.length} selected to log as expenses{f.transactions.length > outs.length ? ` · ${f.transactions.length - outs.length} payments/credits left out` : ''}</span></summary>
          <div className="table-wrap">
            <table>
              <thead><tr><th style={{ width: 36 }} aria-label="Log" /><th>Date</th><th>Description</th><th>Category</th><th className="r">Amount</th></tr></thead>
              <tbody>
                {txns.map((t) => {
                  const dup = logged.has(`${t.date}|${t.amountCents}`);
                  return (
                    <tr key={t.i} className={isPicked(t) ? '' : 'stmt-off'}>
                      <td><input type="checkbox" checked={isPicked(t)} onChange={(ev) => setPicked((p) => ({ ...p, [t.i]: ev.target.checked }))} aria-label={`Log ${t.description}`} /></td>
                      <td className="small" style={{ whiteSpace: 'nowrap' }}>{formatDate(t.date, 'short')}</td>
                      <td className="small">{t.description}{t.direction === 'in' && <span className="tag good" style={{ marginLeft: 6 }}>credit</span>}{dup && <span className="tag" style={{ marginLeft: 6 }}>already logged</span>}</td>
                      <td>
                        {t.direction === 'out' ? (
                          <select value={cats[t.i] ?? t.category} onChange={(ev) => setCats((c) => ({ ...c, [t.i]: ev.target.value }))} aria-label={`Category for ${t.description}`}>
                            <option value="">Uncategorized</option>
                            {catNames.map((n) => <option key={n} value={n}>{n}</option>)}
                          </select>
                        ) : <span className="muted small">—</span>}
                      </td>
                      <td className={`r num ${t.direction === 'in' ? 'gain-pos' : ''}`}>{t.direction === 'in' ? '−' : ''}{formatMoney(t.amountCents)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {err && <div className="error-box" role="alert">{err}</div>}
      <div className="stmt-actions">
        <span className="small muted">{problems.length ? problems[0] : 'Nothing is saved until you click Save.'}</span>
        <button className="primary" disabled={busy} onClick={save}>
          {busy ? 'Saving…' : target === 'new' ? `Create account${chosen.length ? ` + log ${chosen.length}` : ''}` : `Save to account${chosen.length ? ` + log ${chosen.length}` : ''}`}
        </button>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, found, money, date, hint }: {
  label: string; value: string; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  found: { line: string } | null; money?: boolean; date?: boolean; hint?: string;
}) {
  return (
    <label className={`field stmt-field ${found ? 'found' : 'missing'}`}>
      <span className="row" style={{ gap: 6 }}>{label}{found ? <span className="tag good">found</span> : <span className="tag">not found</span>}</span>
      <input type={date ? 'date' : 'text'} inputMode={money ? 'decimal' : undefined} className={money ? 'money' : undefined} value={value} onChange={onChange} placeholder={date ? '' : 'Not found — type it in'} />
      {found ? <span className="stmt-src" title={found.line}>“{found.line.length > 90 ? `${found.line.slice(0, 90)}…` : found.line}”</span> : hint ? <span className="small muted">{hint}</span> : null}
    </label>
  );
}

/** The account type a statement most likely belongs to. */
function suggestType(f: StatementFindings, types: AccountTypeDTO[]): AccountTypeDTO | undefined {
  const by = (k: string) => types.find((t) => t.key === k);
  const text = `${f.institution?.value ?? ''} ${f.balance?.line ?? ''} ${f.statementDate?.line ?? ''}`.toLowerCase();
  switch (f.kind) {
    case 'credit_card': return by('credit_card');
    case 'loan': {
      const federal = /edfinancial|mohela|nelnet|aidvantage|central research|federal/i.test(text);
      const student = federal || /navient|sallie|earnest|laurel|college ave/i.test(text);
      return (federal ? by('student_loan_federal') : student ? by('student_loan_private') : /auto|toyota|honda/i.test(text) ? by('auto_loan') : /mortgage|cooper|rocket/i.test(text) ? by('mortgage') : by('personal_loan')) ?? by('other_debt');
    }
    case 'bank': return /saving/i.test(text) ? (by('savings') ?? by('hysa')) : by('checking');
    case 'investment': return /roth/i.test(text) ? by('roth_ira') : /\bira\b/i.test(text) ? by('traditional_ira') : /401\(?k/i.test(text) ? by('401k') : /\bhsa\b/i.test(text) ? by('hsa') : by('brokerage');
    default: return undefined;
  }
}

function bestMatch(f: StatementFindings, accounts: AccountRow[]): AccountRow | undefined {
  let best: { a: AccountRow; score: number } | undefined;
  const inst = f.institution?.value.toLowerCase();
  const wantClass = f.kind === 'credit_card' || f.kind === 'loan' ? 'liability' : f.kind === 'unknown' ? null : 'asset';
  for (const a of accounts) {
    let score = 0;
    const hay = `${a.name} ${a.institution ?? ''} ${a.notes ?? ''}`.toLowerCase();
    if (f.last4 && hay.includes(f.last4.value)) score += 5;
    if (inst && (a.institution ?? '').toLowerCase().includes(inst)) score += 3;
    if (wantClass && a.type.class === wantClass) score += 1; else if (wantClass) score -= 3;
    if (f.kind === 'credit_card' && a.type.key === 'credit_card') score += 1;
    if (!best || score > best.score) best = { a, score };
  }
  return best && best.score >= 4 ? best.a : undefined;
}

function defaultName(f: StatementFindings, type: AccountTypeDTO | undefined) {
  const inst = f.institution?.value ?? '';
  const label = type?.key === 'credit_card' ? 'card' : type?.label ?? 'account';
  return `${inst ? `${inst} ` : ''}${label}${f.last4 ? ` ••${f.last4.value}` : ''}`.trim();
}
