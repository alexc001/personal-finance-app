import { Fragment, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CATEGORY_LABEL, ACCOUNT_CATEGORIES, parseMoney, percentToPpm, todayISO,
  type AccountInput, type AccountTypeDTO,
} from '@pfa/core';
import { api, ApiError } from '../lib/api';
import { useAccountTypes, useWrite } from '../lib/data';
import { CATEGORY_COLOR } from '../lib/format';
import { Icon } from '../components/Icon';
import { InstitutionInput } from '../components/InstitutionInput';
import { ErrorState, Loading } from '../components/States';
import { useToast } from '../components/Toast';
import { AccountGlyph } from '../components/Glyph';

/** Remembered so the dashboard stops sending a new user here once they choose to skip. */
export const SETUP_SKIP_KEY = 'pfa.setupSkipped';

/** The types most people have, shown as tiles. Anything else (custom types too) is under "More types". */
const COMMON = ['checking', 'savings', 'hysa', 'credit_card', '401k', 'roth_ira', 'brokerage', 'hsa', 'student_loan_federal', 'auto_loan'];

/** A group of accounts: "2 × Checking" or "9 × Student loan (federal) at Edfinancial". */
interface Group { id: string; typeId: string; institution: string; count: number }

/** What the user typed for one account in the grid. Kept as text so half-typed values survive going back a step. */
interface Cells { name?: string; institution?: string; balance?: string; rate?: string; limit?: string }

const COLS = ['name', 'institution', 'balance', 'rate', 'limit'] as const;
type Col = (typeof COLS)[number];

let seq = 0;
const newId = () => `g${++seq}`;

export function Setup() {
  const types = useAccountTypes();
  const nav = useNavigate();
  const toast = useToast();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [groups, setGroups] = useState<Group[]>([]);
  const [cells, setCells] = useState<Record<string, Cells>>({});
  const [created, setCreated] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);

  const byId = useMemo(() => new Map((types.data ?? []).map((t) => [t.id, t])), [types.data]);

  // One grid row per account, in category order (cash first, debt last).
  const rows = useMemo(() => {
    const out: { key: string; group: Group; type: AccountTypeDTO; index: number; defaultName: string }[] = [];
    const order = (g: Group) => ACCOUNT_CATEGORIES.indexOf(byId.get(g.typeId)?.category ?? 'other_asset');
    for (const g of [...groups].sort((a, b) => order(a) - order(b))) {
      const type = byId.get(g.typeId);
      if (!type) continue;
      for (let i = 0; i < g.count; i++) {
        out.push({ key: `${g.id}:${i}`, group: g, type, index: i, defaultName: defaultName(type, g, i) });
      }
    }
    return out;
  }, [groups, byId]);

  const save = useWrite(async (items: AccountInput[]) => api.createAccountsBulk({ items }));

  if (types.isLoading) return <Loading />;
  if (types.error) return <ErrorState error={types.error} />;
  const all = types.data ?? [];
  const common = COMMON.map((k) => all.find((t) => t.key === k)).filter((t): t is AccountTypeDTO => !!t);
  const more = all.filter((t) => !common.includes(t));

  const plainCount = (typeId: string) => groups.find((g) => g.typeId === typeId && !g.institution)?.count ?? 0;
  const bump = (typeId: string, by: number) => setGroups((gs) => {
    const g = gs.find((x) => x.typeId === typeId && !x.institution);
    if (!g) return by > 0 ? [...gs, { id: newId(), typeId, institution: '', count: by }] : gs;
    const count = Math.max(0, Math.min(60, g.count + by));
    return count === 0 ? gs.filter((x) => x !== g) : gs.map((x) => (x === g ? { ...x, count } : x));
  });
  const lenderGroups = groups.filter((g) => g.institution);
  const total = groups.reduce((s, g) => s + g.count, 0);

  const cell = (key: string) => cells[key] ?? {};
  const setCell = (key: string, col: Col, v: string) => setCells((c) => ({ ...c, [key]: { ...c[key], [col]: v } }));

  /** Problems that would stop saving, by row key. Everything else is optional. */
  const problems = new Map<string, string>();
  for (const r of rows) {
    const c = cell(r.key);
    const name = (c.name ?? r.defaultName).trim();
    if (!name) problems.set(r.key, 'Needs a name');
    else if (c.balance?.trim() && parseMoney(c.balance) === null) problems.set(r.key, 'Balance isn’t a number');
    else if (c.rate?.trim() && !validRate(c.rate)) problems.set(r.key, 'Rate should be 0–100');
    else if (c.limit?.trim() && parseMoney(c.limit) === null) problems.set(r.key, 'Limit isn’t a number');
  }

  const submit = () => {
    setError(null);
    if (problems.size) { setError(`Fix ${problems.size} highlighted row${problems.size === 1 ? '' : 's'} first.`); return; }
    const items: AccountInput[] = rows.map((r) => {
      const c = cell(r.key);
      const bal = c.balance?.trim() ? parseMoney(c.balance) : null;
      const rate = c.rate?.trim() ? percentToPpm(Number(c.rate.replace('%', ''))) : null;
      const limit = c.limit?.trim() ? parseMoney(c.limit) : null;
      const inst = (c.institution ?? r.group.institution).trim();
      return {
        typeId: r.type.id,
        name: (c.name ?? r.defaultName).trim(),
        institution: inst || null,
        ratePpm: r.type.rateKind === 'none' ? null : rate,
        creditLimitCents: r.type.key === 'credit_card' ? limit : null,
        ...(bal != null ? { initialBalanceCents: Math.abs(bal), initialBalanceAsOf: todayISO() } : {}),
      };
    });
    save.mutate(items, {
      onSuccess: (res) => { setCreated(res.created); setStep(3); toast(`Added ${res.created} account${res.created === 1 ? '' : 's'}`); window.scrollTo(0, 0); },
      onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not save. Is the app’s server running?'),
    });
  };

  const skip = () => {
    try { localStorage.setItem(SETUP_SKIP_KEY, '1'); } catch { /* storage can be unavailable */ }
    nav('/accounts');
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Quick setup</h1>
          <p>Add all your accounts in a couple of minutes. Only names are required — balances, rates and the rest can wait.</p>
        </div>
        {step !== 3 && <button className="ghost" onClick={skip}>Skip, I’ll add them one at a time</button>}
      </div>

      <ol className="setup-steps" aria-label="Progress">
        {['Pick what you have', 'Fill in what you know', 'Done'].map((label, i) => (
          <li key={label} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}><span>{step > i + 1 ? '✓' : i + 1}</span>{label}</li>
        ))}
      </ol>

      {step === 1 && (
        <div className="stack">
          <div className="card">
            <h2>How many of each do you have?</h2>
            <p className="muted" style={{ marginTop: 4 }}>Tap + for each account. Two checking accounts? Tap twice.</p>
            <div className="setup-tiles">
              {common.map((t) => <TypeTile key={t.id} type={t} count={plainCount(t.id)} onBump={(n) => bump(t.id, n)} />)}
            </div>
            {more.length > 0 && (
              <>
                <button className="ghost" style={{ marginTop: 14 }} onClick={() => setShowMore((s) => !s)} aria-expanded={showMore}>
                  <span className={`caret ${showMore ? '' : 'closed'}`}>▾</span> More types ({more.length})
                </button>
                {showMore && (
                  <div className="setup-tiles" style={{ marginTop: 12 }}>
                    {more.map((t) => <TypeTile key={t.id} type={t} count={plainCount(t.id)} onBump={(n) => bump(t.id, n)} />)}
                  </div>
                )}
              </>
            )}
          </div>

          <LenderGroups all={all} groups={lenderGroups} byId={byId}
            onAdd={(g) => setGroups((gs) => [...gs, { ...g, id: newId() }])}
            onRemove={(id) => setGroups((gs) => gs.filter((g) => g.id !== id))} />

          <div className="setup-bar">
            <span className="muted">{total === 0 ? 'Nothing picked yet' : `${total} account${total === 1 ? '' : 's'} to add`}</span>
            <button className="primary" disabled={total === 0} onClick={() => { setStep(2); window.scrollTo(0, 0); }}>Next: fill in balances →</button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="stack">
          <div className="card info-box">
            Leave anything blank and fill it in later. Tips: <b>Enter</b> moves down a column, and you can paste a whole column of
            balances or rates copied from a spreadsheet or statement.
          </div>
          <div className="card" style={{ padding: 0 }}>
            <div className="table-wrap">
              <table className="setup-grid">
                <thead>
                  <tr><th>Name</th><th>Institution</th><th className="r">Balance today</th><th className="r">Rate %</th><th className="r">Credit limit</th><th aria-label="Remove" /></tr>
                </thead>
                <tbody>
                  {rows.map((r, ri) => {
                    const c = cell(r.key);
                    const first = ri === 0 || rows[ri - 1]!.type.category !== r.type.category;
                    const problem = problems.get(r.key);
                    const props = (col: Col) => ({
                      'data-row': ri, 'data-col': col,
                      onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
                        if (e.key === 'Enter') { e.preventDefault(); focusCell(ri + (e.shiftKey ? -1 : 1), col); }
                      },
                      onPaste: (e: React.ClipboardEvent<HTMLInputElement>) => {
                        const lines = e.clipboardData.getData('text').split(/\r?\n/).map((s) => s.split('\t')[0]!.trim()).filter((s, i, a) => s !== '' || i < a.length - 1);
                        if (lines.length < 2) return;
                        e.preventDefault();
                        setCells((prev) => {
                          const next = { ...prev };
                          lines.forEach((v, k) => { const t = rows[ri + k]; if (t) next[t.key] = { ...next[t.key], [col]: v }; });
                          return next;
                        });
                      },
                    });
                    return (
                      <Fragment key={r.key}>
                        {first && (
                          <tr className="group"><td colSpan={6}>
                            <span className="dot" style={{ background: CATEGORY_COLOR[r.type.category] }} /> {CATEGORY_LABEL[r.type.category]}
                          </td></tr>
                        )}
                        <tr className={problem ? 'row-bad' : undefined}>
                          <td data-label="Name">
                            <input value={c.name ?? r.defaultName} maxLength={80} onChange={(e) => setCell(r.key, 'name', e.target.value)} aria-label="Account name" {...props('name')} />
                            <div className="small muted">{(c.name ?? r.defaultName).trim() !== r.type.label && r.type.label}{problem && <span className="gain-neg"> · {problem}</span>}</div>
                          </td>
                          <td data-label="Institution">
                            <InstitutionInput type={r.type} value={c.institution ?? r.group.institution} onChange={(v) => setCell(r.key, 'institution', v)} placeholder="Optional" />
                          </td>
                          <td data-label="Balance" className="r">
                            <input className="money" inputMode="decimal" placeholder={r.type.class === 'liability' ? 'Owed' : '0.00'} value={c.balance ?? ''}
                              onChange={(e) => setCell(r.key, 'balance', e.target.value)} aria-label={`${r.type.class === 'liability' ? 'Amount owed' : 'Balance'} for ${c.name ?? r.defaultName}`} {...props('balance')} />
                          </td>
                          <td data-label={rateLabel(r.type)} className="r">
                            {r.type.rateKind === 'none' ? <span className="muted small">—</span> : (
                              <input className="money" inputMode="decimal" placeholder={ratePlaceholder(r.type)} value={c.rate ?? ''}
                                onChange={(e) => setCell(r.key, 'rate', e.target.value)} aria-label={`${rateLabel(r.type)} for ${c.name ?? r.defaultName}`} {...props('rate')} />
                            )}
                          </td>
                          <td data-label="Credit limit" className="r">
                            {r.type.key === 'credit_card' ? (
                              <input className="money" inputMode="decimal" placeholder="0.00" value={c.limit ?? ''}
                                onChange={(e) => setCell(r.key, 'limit', e.target.value)} aria-label={`Credit limit for ${c.name ?? r.defaultName}`} {...props('limit')} />
                            ) : <span className="muted small hide-sm">—</span>}
                          </td>
                          <td className="r">
                            <button className="icon ghost" title="Remove" aria-label={`Remove ${c.name ?? r.defaultName}`}
                              onClick={() => setGroups((gs) => gs.flatMap((g) => g.id !== r.group.id ? [g] : g.count > 1 ? [{ ...g, count: g.count - 1 }] : []))}>
                              <Icon name="close" size={16} />
                            </button>
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
          {error && <div className="error-box" role="alert">{error}</div>}
          <div className="setup-bar">
            <button onClick={() => setStep(1)}>← Back</button>
            <button className="primary" disabled={rows.length === 0 || save.isPending} onClick={submit}>
              {save.isPending ? 'Adding…' : `Add ${rows.length} account${rows.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="stack">
          <div className="card hero">
            <div>
              <div className="k-label">All set</div>
              <div className="setup-done-title">{created} account{created === 1 ? '' : 's'} added</div>
              <p style={{ margin: '8px 0 0' }}>Your dashboard, net worth and loan pages already use them. A few optional extras make the numbers sharper:</p>
            </div>
          </div>
          <div className="setup-next">
            <NextCard to="/accounts" title="Fees, statement dates and payoff goals" text="Accounts that still need a fee check are tagged. Open one to add the rest." />
            <NextCard to="/cash-flow" title="Add your income and bills" text="Powers the budget, cash-flow chart and the money-flow diagram." />
            <NextCard to="/budget" title="Set a monthly plan" text="See what’s left to spend each month." />
            <NextCard to="/" title="Go to the dashboard" text="Everything at a glance." />
          </div>
          <div><button onClick={() => { setGroups([]); setCells({}); setStep(1); }}><Icon name="plus" /> Add more accounts</button></div>
        </div>
      )}
    </>
  );
}

function TypeTile({ type, count, onBump }: { type: AccountTypeDTO; count: number; onBump: (n: number) => void }) {
  return (
    <div className={`setup-tile ${count ? 'on' : ''}`}>
      <button className="setup-tile-main" onClick={() => onBump(1)} aria-label={`Add a ${type.label} account`}>
        <AccountGlyph account={{ type }} size={34} />
        <span>{type.label}</span>
      </button>
      <div className="stepper" role="group" aria-label={`${type.label} count`}>
        <button className="icon ghost" onClick={() => onBump(-1)} disabled={!count} aria-label={`One fewer ${type.label}`}>−</button>
        <b aria-live="polite">{count}</b>
        <button className="icon ghost" onClick={() => onBump(1)} aria-label={`One more ${type.label}`}>+</button>
      </div>
    </div>
  );
}

/** "9 federal loans at Edfinancial" in one step: each becomes its own account, named and grouped by lender. */
function LenderGroups({ all, groups, byId, onAdd, onRemove }: {
  all: AccountTypeDTO[]; groups: Group[]; byId: Map<string, AccountTypeDTO>;
  onAdd: (g: Omit<Group, 'id'>) => void; onRemove: (id: string) => void;
}) {
  const debtTypes = all.filter((t) => t.class === 'liability');
  const [typeId, setTypeId] = useState(() => (all.find((t) => t.key === 'student_loan_federal') ?? debtTypes[0] ?? all[0])?.id ?? '');
  const [institution, setInstitution] = useState('');
  const [count, setCount] = useState('4');
  const n = Math.round(Number(count));
  const ok = typeId && institution.trim() && Number.isFinite(n) && n >= 1 && n <= 60;
  const type = byId.get(typeId);
  const others = all.filter((t) => t.class !== 'liability');
  return (
    <div className="card">
      <h2>Several from one lender?</h2>
      <p className="muted" style={{ marginTop: 4 }}>
        Student loans often come as many separate loans from one servicer. Add them all at once — each gets its own balance and rate on the next step.
      </p>
      <form className="form-grid lender-form" onSubmit={(e) => { e.preventDefault(); if (ok) { onAdd({ typeId, institution: institution.trim(), count: n }); setInstitution(''); } }}>
        <label>Type
          <select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            <optgroup label="Debt">{debtTypes.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>
            <optgroup label="Assets">{others.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>
          </select>
        </label>
        <label>Lender or institution
          <InstitutionInput type={type} value={institution} onChange={setInstitution} placeholder="e.g. Edfinancial" />
        </label>
        <label>How many
          <input type="number" min={1} max={60} inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />
        </label>
        <button type="submit" className="primary" disabled={!ok}><Icon name="plus" /> Add group</button>
      </form>
      {groups.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          {groups.map((g) => (
            <span key={g.id} className="tag setup-group">
              <b>{g.count} ×</b> {byId.get(g.typeId)?.label} · {g.institution}
              <button className="icon ghost" onClick={() => onRemove(g.id)} aria-label={`Remove ${g.institution} group`}><Icon name="close" size={14} /></button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function NextCard({ to, title, text }: { to: string; title: string; text: string }) {
  return (
    <Link to={to} className="card setup-next-card">
      <b>{title}</b>
      <span className="muted">{text}</span>
      <span className="setup-next-go">Open →</span>
    </Link>
  );
}

function focusCell(row: number, col: Col) {
  const el = document.querySelector<HTMLInputElement>(`input[data-row="${row}"][data-col="${col}"]`);
  if (el) { el.focus(); el.select(); }
}

function defaultName(type: AccountTypeDTO, g: Group, i: number): string {
  const many = g.count > 1;
  const noun = type.key === 'credit_card' ? 'card' : type.class === 'liability' ? 'loan' : '';
  if (g.institution) {
    const base = noun ? `${g.institution} ${noun}` : `${g.institution} ${type.label}`;
    return many ? `${base} ${i + 1}` : base;
  }
  return many ? `${type.label} ${i + 1}` : type.label;
}

function validRate(s: string) {
  const v = Number(s.replace('%', '').trim());
  return Number.isFinite(v) && v >= 0 && v <= 100;
}

function rateLabel(t: AccountTypeDTO) {
  return t.rateKind === 'apy' ? 'APY %' : t.rateKind === 'expected_return' ? 'Expected return %' : t.rateKind === 'interest_charged' ? 'Interest rate %' : 'Rate';
}

function ratePlaceholder(t: AccountTypeDTO) {
  return t.rateKind === 'apy' ? 'e.g. 4.2' : t.rateKind === 'expected_return' ? 'e.g. 7' : 'e.g. 6.5';
}

