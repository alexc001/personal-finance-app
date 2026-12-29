import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ConfirmDialog } from '../components/Dialog';
import { ACCOUNT_CATEGORIES, CATEGORY_LABEL, RATE_KINDS, type AccountCategory, type RateKind } from '@pfa/core';
import { ApiError, api } from '../lib/api';
import { useAccountTypes, useWrite } from '../lib/data';
import { ACCENTS, SURFACES, useAccent, useDensity, useScene, useSurface, useTheme, type ScenePref, type ThemePref } from '../lib/theme';
import { ErrorState, Loading } from '../components/States';
import { Icon } from '../components/Icon';
import { useToast } from '../components/Toast';
import { LEGAL } from '../legal/config';

const RATE_KIND_LABEL: Record<RateKind, string> = {
  apy: 'Stated APY (savings-like)',
  expected_return: 'Assumed return (investment-like)',
  interest_charged: 'Interest charged (debt)',
  none: 'No rate',
};

export function Settings() {
  const [theme, setTheme] = useTheme();
  const types = useAccountTypes();
  const toast = useToast();
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<AccountCategory>('investment');
  const [rateKind, setRateKind] = useState<RateKind>('expected_return');
  const create = useWrite(() => api.createAccountType({ label: label.trim(), category, rateKind }));
  const remove = useWrite((id: string) => api.deleteAccountType(id));
  const [err, setErr] = useState<string | null>(null);

  if (types.error) return <ErrorState error={types.error} />;
  if (!types.data) return <Loading />;
  const custom = types.data.filter((t) => !t.isBuiltin);

  return (
    <>
      <div className="page-head"><div><h1>Settings</h1><p>Appearance, account types and where your data lives.</p></div></div>
      <div className="stack" style={{ maxWidth: 860 }}>
        <Appearance theme={theme} setTheme={setTheme} />

        <div className="card">
          <div className="card-head">
            <div><h2>Custom account types</h2><span className="small muted">For anything the built-in list doesn't cover</span></div>
          </div>
          <form className="form-grid type-form" style={{ alignItems: 'end' }}
            onSubmit={(e) => {
              e.preventDefault();
              setErr(null);
              create.mutate(undefined, {
                onSuccess: () => { toast(`Added ${label.trim()}`); setLabel(''); },
                onError: (x) => setErr(x instanceof ApiError ? x.fieldError('label') ?? x.message : String(x)),
              });
            }}>
            <label className="field">Name<input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Crypto, I bonds" maxLength={60} /></label>
            <label className="field">Group
              <select value={category} onChange={(e) => { const c = e.target.value as AccountCategory; setCategory(c); if (c === 'debt') setRateKind('interest_charged'); }}>
                {ACCOUNT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}
              </select>
            </label>
            <label className="field">Rate means
              <select value={rateKind} onChange={(e) => setRateKind(e.target.value as RateKind)}>
                {RATE_KINDS.map((k) => <option key={k} value={k}>{RATE_KIND_LABEL[k]}</option>)}
              </select>
            </label>
            <button className="primary" type="submit" disabled={!label.trim() || create.isPending}><Icon name="plus" size={16} /> Add</button>
          </form>
          {err && <div className="error-box" style={{ marginTop: 10 }}>{err}</div>}
          {custom.length > 0 && (
            <table style={{ marginTop: 14 }}>
              <tbody>
                {custom.map((t) => (
                  <tr key={t.id}>
                    <td>{t.label}</td>
                    <td className="muted">{CATEGORY_LABEL[t.category]}</td>
                    <td className="muted small">{t.accountCount} account{t.accountCount === 1 ? '' : 's'}</td>
                    <td className="r">
                      <button className="icon ghost danger" disabled={t.accountCount > 0} title={t.accountCount ? 'In use by accounts' : 'Delete type'}
                        aria-label={`Delete ${t.label}`} onClick={() => remove.mutate(t.id, { onSuccess: () => toast('Type deleted') })}>
                        <Icon name="trash" size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <details style={{ marginTop: 14 }}>
            <summary className="small muted" style={{ cursor: 'pointer' }}>Built-in types ({types.data.length - custom.length})</summary>
            <div className="small" style={{ columns: 2, marginTop: 8, color: 'var(--ink-2)' }}>
              {types.data.filter((t) => t.isBuiltin).map((t) => <div key={t.id}>{t.label} <span className="muted">· {CATEGORY_LABEL[t.category]}</span></div>)}
            </div>
          </details>
        </div>

        <BackupCard />
        <LegalCard />
      </div>
    </>
  );
}

function BackupCard() {
  const info = useQuery({ queryKey: ['backups'], queryFn: api.backups });
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; data: unknown; counts: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const backup = useWrite(api.backupNow);
  const restore = useWrite((d: unknown) => api.restore(d));

  const pick = async (f: File | undefined) => {
    setErr(null);
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const d = data?.data ?? {};
      const counts = `${d.accounts?.length ?? 0} accounts, ${d.balanceSnapshots?.length ?? 0} balance entries, ${d.expenses?.length ?? 0} expenses`;
      setPending({ name: f.name, data, counts });
    } catch {
      setErr('That file is not a valid backup (.json).');
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <div className="card">
      <div className="card-head"><div><h2>Backups & export</h2><span className="small muted">Your data stays on this computer. Nothing is sent anywhere.</span></div></div>
      <div className="stack" style={{ gap: 14 }}>
        <div>
          <div style={{ fontWeight: 600 }}>Automatic backups</div>
          <p className="small" style={{ margin: '4px 0 8px', color: 'var(--ink-2)' }}>
            Saved once a day while the app is running (the last 30 are kept) to <span className="mono">{info.data?.dir ?? '…'}</span>.
            For a copy off this computer, put that folder somewhere you already back up, or export a backup below.
          </p>
          <div className="row">
            <span className="small muted">{info.data?.latest ? `Last backup ${new Date(info.data.latest.at).toLocaleString()}` : 'No backup yet'}</span>
            <button onClick={() => backup.mutate(undefined, { onSuccess: () => { toast('Backup saved'); info.refetch(); } })} disabled={backup.isPending}>Back up now</button>
          </div>
        </div>
        <div>
          <div style={{ fontWeight: 600 }}>Download</div>
          <div className="row" style={{ marginTop: 8 }}>
            <a className="btn" href="/api/export" download>Full backup (.json)</a>
            {(['accounts', 'balances', 'transactions', 'expenses', 'income'] as const).map((k) => (
              <a key={k} className="btn" href={`/api/export/${k}.csv`} download>{k[0]!.toUpperCase() + k.slice(1)} (.csv)</a>
            ))}
          </div>
          <p className="small muted" style={{ margin: '6px 0 0' }}>CSV files open in Excel or Google Sheets.</p>
        </div>
        <div>
          <div style={{ fontWeight: 600 }}>Import from CSV</div>
          <p className="small" style={{ margin: '4px 0 8px', color: 'var(--ink-2)' }}>Bring in expenses from a bank or card export, or balance history from an old spreadsheet.</p>
          <Link className="btn" to="/import">Import statements & files…</Link>
        </div>
        <div>
          <div style={{ fontWeight: 600 }}>Restore from a backup</div>
          <p className="small" style={{ margin: '4px 0 8px', color: 'var(--ink-2)' }}>Replaces everything in the app with the backup's contents. A backup of your current data is saved first.</p>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => pick(e.target.files?.[0])} />
          <button onClick={() => fileRef.current?.click()}>Choose backup file…</button>
          {err && <div className="error-box" style={{ marginTop: 8 }}>{err}</div>}
          {restore.error && <div className="error-box" style={{ marginTop: 8 }}>{(restore.error as Error).message}</div>}
        </div>
      </div>
      <ConfirmDialog
        open={!!pending} title="Restore this backup?" confirmLabel="Replace my data" busy={restore.isPending}
        message={<>Everything currently in the app will be replaced by <b>{pending?.name}</b> ({pending?.counts}). Your current data is backed up first.</>}
        onClose={() => setPending(null)}
        onConfirm={() => pending && restore.mutate(pending.data, { onSuccess: () => { toast('Backup restored'); setPending(null); info.refetch(); } })}
      />
    </div>
  );
}

function Appearance({ theme, setTheme }: { theme: ThemePref; setTheme: (t: ThemePref) => void }) {
  const [accent, setAccent] = useAccent();
  const [surface, setSurface] = useSurface();
  const [density, setDensity] = useDensity();
  const [scene, setScene] = useScene();
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <div className="card">
      <div className="card-head"><div><h2>Appearance</h2><span className="small muted">Saved on this computer. Changes apply instantly.</span></div></div>
      <div className="stack" style={{ gap: 18 }}>
        <div>
          <div className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Mode</div>
          <div className="seg" role="group" aria-label="Theme">
            {(['system', 'light', 'dark'] as ThemePref[]).map((t) => (
              <button key={t} className={theme === t ? 'on' : ''} onClick={() => setTheme(t)} aria-pressed={theme === t}>
                {t === 'system' ? 'Match computer' : t === 'light' ? 'Light' : 'Dark'}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Accent colour</div>
          <div className="swatches">
            {ACCENTS.map((a) => (
              <button key={a.key} className={`swatch ${accent === a.key ? 'on' : ''}`} onClick={() => setAccent(a.key)} aria-pressed={accent === a.key} aria-label={`${a.label} accent`}>
                <i style={{ background: dark ? a.dark : a.light }} /><span>{a.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Background</div>
          <div className="seg" role="group" aria-label="Background">
            {SURFACES.map((x) => <button key={x.key} className={surface === x.key ? 'on' : ''} onClick={() => setSurface(x.key)} aria-pressed={surface === x.key} title={x.hint}>{x.label}</button>)}
          </div>
        </div>
        <div>
          <div className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Animated background</div>
          <div className="seg" role="group" aria-label="Animated background">
            {([['auto', 'Auto'], ['night', '🌌 Night sky'], ['clouds', '☁️ Clouds'], ['off', 'Off']] as [ScenePref, string][]).map(([k, l]) => (
              <button key={k} className={scene === k ? 'on' : ''} onClick={() => setScene(k)} aria-pressed={scene === k}>{l}</button>
            ))}
          </div>
          <p className="small muted" style={{ margin: '6px 0 0' }}>Auto shows the night sky in dark mode and clouds in light mode. It pauses when the window is hidden and stays still if your computer is set to reduce motion.</p>
        </div>
        <div>
          <div className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Layout density</div>
          <div className="seg" role="group" aria-label="Density">
            <button className={density === 'comfortable' ? 'on' : ''} onClick={() => setDensity('comfortable')} aria-pressed={density === 'comfortable'}>Comfortable</button>
            <button className={density === 'compact' ? 'on' : ''} onClick={() => setDensity('compact')} aria-pressed={density === 'compact'}>Compact</button>
          </div>
          <p className="small muted" style={{ margin: '6px 0 0' }}>Compact fits more rows on screen: handy with lots of accounts.</p>
        </div>
      </div>
    </div>
  );
}

function LegalCard() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  return (
    <div className="card">
      <div className="card-head"><div><h2>Legal</h2><span className="small muted">Version {LEGAL.VERSION}{me.data?.termsAcceptedAt ? ` · you accepted on ${new Date(me.data.termsAcceptedAt).toLocaleDateString()}` : ''}</span></div></div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <Link className="btn" to="/legal?doc=terms">Terms of Service</Link>
        <Link className="btn" to="/legal?doc=privacy">Privacy Policy</Link>
        <Link className="btn" to="/legal?doc=accuracy">Not connected to your bank</Link>
      </div>
    </div>
  );
}
