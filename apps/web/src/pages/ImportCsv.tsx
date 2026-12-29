import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatDate, formatMoney } from '@pfa/core';
import { ApiError, api } from '../lib/api';
import { useAccountRows, useAccountTypes, useCategories, useWrite } from '../lib/data';
import { fileKind, readSpreadsheet } from '../lib/fileReaders';
import { StatementCard } from '../components/StatementCard';
import { guessColumn, parseCsv, parseDate, parseMoney } from '../lib/csv';
import { Icon } from '../components/Icon';

type Kind = 'expenses' | 'balances';
const FIELDS: Record<Kind, { key: string; label: string; required: boolean; words: string[] }[]> = {
  expenses: [
    { key: 'date', label: 'Date', required: true, words: ['date', 'posted', 'transaction date'] },
    { key: 'amount', label: 'Amount', required: true, words: ['amount', 'debit', 'value', 'total'] },
    { key: 'category', label: 'Category', required: false, words: ['category', 'type'] },
    { key: 'note', label: 'Note', required: false, words: ['description', 'memo', 'note', 'payee', 'merchant', 'name'] },
  ],
  balances: [
    { key: 'date', label: 'Date', required: true, words: ['date', 'as of', 'month'] },
    { key: 'account', label: 'Account name', required: true, words: ['account', 'name'] },
    { key: 'amount', label: 'Balance', required: true, words: ['balance', 'amount', 'value'] },
  ],
};

export function ImportCsv() {
  const [kind, setKind] = useState<Kind>('expenses');
  const [file, setFile] = useState<{ name: string; rows: string[][] } | null>(null);
  const [sheets, setSheets] = useState<{ file: string; list: { name: string; rows: string[][] }[] } | null>(null);
  const [pdfs, setPdfs] = useState<{ id: number; file: File }[]>([]);
  const [dropping, setDropping] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const types = useAccountTypes();
  const multiRef = useRef<HTMLInputElement>(null);
  const [map, setMap] = useState<Record<string, number>>({});
  const [skipPositive, setSkipPositive] = useState(true);
  const [createCats, setCreateCats] = useState(true);
  const [done, setDone] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cats = useCategories();
  const { rows: accounts } = useAccountRows();

  const headers = file?.rows[0] ?? [];
  const body = file?.rows.slice(1) ?? [];
  const useRows = (name: string, rows: string[][]) => {
    setFile({ name, rows });
    const h = rows[0] ?? [];
    setMap(Object.fromEntries(FIELDS[kind].map((fl) => [fl.key, guessColumn(h, fl.words)])));
  };
  const pick = async (f: File | undefined) => {
    setDone(null);
    if (!f) return;
    if (fileKind(f) === 'xlsx') {
      try {
        const list = await readSpreadsheet(f);
        if (!list.length) { setNotice(`${f.name} has no data in it.`); return; }
        setSheets(list.length > 1 ? { file: f.name, list } : null);
        useRows(list.length > 1 ? `${f.name} · ${list[0]!.name}` : f.name, list[0]!.rows);
      } catch { setNotice(`${f.name} couldn’t be read. If it’s an older .xls file, open it in Excel and save it as .xlsx or .csv.`); }
    } else {
      useRows(f.name, parseCsv(await f.text()));
      setSheets(null);
    }
    if (fileRef.current) fileRef.current.value = '';
  };
  const addFiles = (list: FileList | File[] | null) => {
    if (!list) return;
    setNotice(null);
    const files = [...list];
    const unsupported = files.filter((f) => fileKind(f) === 'unsupported');
    const newPdfs = files.filter((f) => fileKind(f) === 'pdf');
    const tables = files.filter((f) => fileKind(f) === 'csv' || fileKind(f) === 'xlsx');
    if (newPdfs.length) setPdfs((p) => [...p, ...newPdfs.map((file, i) => ({ id: Date.now() + i, file }))]);
    if (tables.length) void pick(tables[0]);
    const msgs: string[] = [];
    if (tables.length > 1) msgs.push(`Spreadsheets are imported one at a time: showing ${tables[0]!.name} first.`);
    if (unsupported.length) msgs.push(`Can’t read ${unsupported.map((f) => f.name).join(', ')}. Use PDF, Excel (.xlsx) or CSV. For an older .xls file, save it as .xlsx first.`);
    if (msgs.length) setNotice(msgs.join(' '));
    if (multiRef.current) multiRef.current.value = '';
  };

  const hasNegatives = kind === 'expenses' && map.amount! >= 0 && body.some((r) => (parseMoney(r[map.amount!] ?? '') ?? 0) < 0);
  const parsed = useMemo(() => body.map((r, i) => {
    const get = (k: string) => (map[k] != null && map[k]! >= 0 ? (r[map[k]!] ?? '').trim() : '');
    const date = parseDate(get('date'));
    const amt = parseMoney(get('amount'));
    if (!date) return { i, ok: false as const, why: `Unreadable date "${get('date')}"` };
    if (amt == null) return { i, ok: false as const, why: `Unreadable amount "${get('amount')}"` };
    if (kind === 'expenses') {
      if (hasNegatives && skipPositive && amt > 0) return { i, ok: false as const, skip: true, why: 'Deposit / credit (skipped)' };
      const cents = Math.abs(amt);
      if (cents === 0) return { i, ok: false as const, skip: true, why: 'Zero amount' };
      return { i, ok: true as const, row: { occurredOn: date, amountCents: cents, category: get('category') || null, note: get('note').slice(0, 200) || null } };
    }
    const account = get('account');
    if (!account) return { i, ok: false as const, why: 'Missing account name' };
    if (amt < 0) return { i, ok: false as const, why: 'Balances can’t be negative (enter debts as positive amounts)' };
    const known = accounts?.some((a) => a.name.trim().toLowerCase() === account.toLowerCase());
    if (!known) return { i, ok: false as const, why: `No account named "${account}"` };
    return { i, ok: true as const, row: { asOf: date, account, balanceCents: amt } };
  }), [body, map, kind, hasNegatives, skipPositive, accounts]);
  const good = parsed.filter((p) => p.ok);
  const bad = parsed.filter((p) => !p.ok && !('skip' in p && p.skip));
  const skipped = parsed.length - good.length - bad.length;
  const missingRequired = FIELDS[kind].some((f) => f.required && (map[f.key] ?? -1) < 0);
  const unknownCats = kind === 'expenses' && cats.data
    ? [...new Set(good.map((g) => ('row' in g ? (g.row as { category: string | null }).category : null)).filter((c): c is string => !!c && !cats.data!.some((x) => x.name.toLowerCase() === c.toLowerCase())))]
    : [];

  const run = useWrite(async () => {
    const rows = good.map((g) => g.row);
    if (kind === 'expenses') {
      const r = await api.importExpenses({ rows: rows as never, createCategories: createCats });
      return `Imported ${r.imported} expense${r.imported === 1 ? '' : 's'}${r.categoriesCreated ? ` and created ${r.categoriesCreated} categor${r.categoriesCreated === 1 ? 'y' : 'ies'}` : ''}.`;
    }
    const r = await api.importBalances({ rows: rows as never });
    return `Imported ${r.imported} balance entries across ${r.accounts} account${r.accounts === 1 ? '' : 's'}.`;
  });

  return (
    <>
      <div className="page-head">
        <div><h1>Import statements & files</h1><p>No bank login needed. Drop in statements and spreadsheets you already have, check what was found, and save.</p></div>
      </div>
      <div className="stack" style={{ maxWidth: 1100 }}>
        <div
          className={`card dropzone ${dropping ? 'over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDropping(true); }}
          onDragLeave={() => setDropping(false)}
          onDrop={(e) => { e.preventDefault(); setDropping(false); addFiles(e.dataTransfer.files); }}
        >
          <input ref={multiRef} type="file" multiple accept=".pdf,application/pdf,.csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden onChange={(e) => addFiles(e.target.files)} />
          <div className="dz-icon"><Icon name="upload" size={28} /></div>
          <h2>Drop statements or spreadsheets here</h2>
          <p className="muted">PDF statements (credit cards, loans, bank and investment accounts), Excel (.xlsx) or CSV.</p>
          <button className="primary" onClick={() => multiRef.current?.click()}><Icon name="plus" size={16} /> Choose files</button>
          <div className="dz-kinds">
            <span><b>PDF statement</b> → balance, rate, due date, limit, fees and purchases</span>
            <span><b>Excel / CSV</b> → expenses or balance history</span>
          </div>
          <p className="dz-private small"><Icon name="lock" size={14} /> Files are read right here on this computer. They’re never uploaded, and the file itself isn’t kept — only the numbers you choose to save.</p>
        </div>
        {notice && <div className="banner warn small">{notice}</div>}

        {pdfs.map((p) => (
          <StatementCard key={p.id} file={p.file} accounts={accounts ?? []} types={types.data ?? []} categories={cats.data ?? []}
            onRemove={() => setPdfs((x) => x.filter((y) => y.id !== p.id))} />
        ))}

        <div className="card">
          <div className="card-head"><div><h2>Spreadsheet or CSV</h2><span className="small muted">Pick what the file contains, then match its columns.</span></div></div>
          <div className="row" style={{ marginBottom: 14 }}>
            <div className="seg" role="group" aria-label="What to import">
              <button className={kind === 'expenses' ? 'on' : ''} onClick={() => { setKind('expenses'); setFile(null); }}>Expenses</button>
              <button className={kind === 'balances' ? 'on' : ''} onClick={() => { setKind('balances'); setFile(null); }}>Balance history</button>
            </div>
            <input ref={fileRef} type="file" accept=".csv,text/csv,.xlsx" hidden onChange={(e) => pick(e.target.files?.[0])} />
            <button onClick={() => fileRef.current?.click()}><Icon name="plus" size={16} /> Choose Excel or CSV</button>
            {file && <span className="small muted">{file.name} · {body.length} rows</span>}
            {sheets && (
              <label className="row small" style={{ gap: 6 }}>Sheet
                <select onChange={(e) => { const sh = sheets.list[Number(e.target.value)]!; useRows(`${sheets.file} · ${sh.name}`, sh.rows); }}>
                  {sheets.list.map((sh, i) => <option key={sh.name} value={i}>{sh.name} ({sh.rows.length} rows)</option>)}
                </select>
              </label>
            )}
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {kind === 'expenses'
              ? 'Most banks and card issuers offer "Download transactions" as CSV. Needs a date and an amount column; category and description are optional.'
              : 'One row per account per date: date, account name (exactly as in this app), balance. Debts are entered as positive amounts owed.'}
          </p>
        </div>

        {file && (
          <div className="card">
            <div className="card-head"><h2>Match the columns</h2></div>
            <div className="form-grid map-grid" style={{ ['--cols' as string]: FIELDS[kind].length }}>
              {FIELDS[kind].map((f) => (
                <label key={f.key} className="field">{f.label}{!f.required && <span className="hint">Optional</span>}
                  <select value={map[f.key] ?? -1} onChange={(e) => setMap({ ...map, [f.key]: Number(e.target.value) })}>
                    <option value={-1}>{f.required ? 'Choose a column' : 'None'}</option>
                    {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                  </select>
                </label>
              ))}
            </div>
            {hasNegatives && (
              <label className="row small" style={{ gap: 8, marginTop: 12, flexWrap: 'nowrap' }}>
                <input type="checkbox" checked={skipPositive} onChange={(e) => setSkipPositive(e.target.checked)} style={{ width: 18, minHeight: 18 }} />
                This file shows spending as negative numbers. Skip positive rows (deposits, refunds, payments to the card).
              </label>
            )}
            {unknownCats.length > 0 && (
              <label className="row small" style={{ gap: 8, marginTop: 8, flexWrap: 'nowrap' }}>
                <input type="checkbox" checked={createCats} onChange={(e) => setCreateCats(e.target.checked)} style={{ width: 18, minHeight: 18 }} />
                Create {unknownCats.length} new categor{unknownCats.length === 1 ? 'y' : 'ies'} ({unknownCats.slice(0, 5).join(', ')}{unknownCats.length > 5 ? '…' : ''}) under Variable expenses. Otherwise they import as Uncategorized.
              </label>
            )}
          </div>
        )}

        {file && !missingRequired && (
          <div className="card" style={{ padding: 0 }}>
            <div className="card-head" style={{ padding: '18px 20px 0' }}>
              <div><h2>Preview</h2><span className="small muted"><span className="gain-pos">{good.length} ready</span>{skipped ? ` · ${skipped} skipped` : ''}{bad.length ? <span className="gain-neg"> · {bad.length} with problems (won't import)</span> : ''}</span></div>
              <button className="primary" disabled={!good.length || run.isPending} onClick={() => run.mutate(undefined, { onSuccess: (msg) => { setDone(msg); setFile(null); } })}>
                Import {good.length} row{good.length === 1 ? '' : 's'}
              </button>
            </div>
            {run.error && <div className="error-box" style={{ margin: '12px 20px 0' }}>{(run.error as Error).message}{run.error instanceof ApiError && run.error.issues.length ? ` (${run.error.issues[0]!.path}: ${run.error.issues[0]!.message})` : ''}</div>}
            <div className="table-wrap" style={{ maxHeight: 420, overflow: 'auto', marginTop: 10 }}>
              <table>
                <thead><tr><th>#</th><th>Date</th><th>{kind === 'expenses' ? 'Category' : 'Account'}</th>{kind === 'expenses' && <th>Note</th>}<th className="r">Amount</th><th>Status</th></tr></thead>
                <tbody>
                  {parsed.slice(0, 200).map((p) => {
                    const r = 'row' in p ? (p.row as unknown as Record<string, string | number | null | undefined>) : null;
                    return (
                      <tr key={p.i} style={{ opacity: !p.ok ? 0.6 : 1 }}>
                        <td className="muted small">{p.i + 2}</td>
                        <td>{r ? formatDate(String(r.occurredOn ?? r.asOf), 'short') : '—'}</td>
                        <td>{r ? String(r.category ?? r.account ?? 'Uncategorized') : ''}</td>
                        {kind === 'expenses' && <td className="small muted">{r?.note as string}</td>}
                        <td className="r num">{r ? formatMoney(Number(r.amountCents ?? r.balanceCents)) : ''}</td>
                        <td className={`small ${p.ok ? 'gain-pos' : 'skip' in p && p.skip ? 'muted' : 'gain-neg'}`}>{p.ok ? 'Ready' : p.why}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {parsed.length > 200 && <p className="small muted" style={{ padding: '0 20px' }}>Showing the first 200 of {parsed.length} rows.</p>}
          </div>
        )}
        {done && <div className="banner info"><b>{done}</b><span className="spacer" /><Link className="btn" to={kind === 'expenses' ? '/cash-flow' : '/net-worth'}>View</Link></div>}
      </div>
    </>
  );
}
