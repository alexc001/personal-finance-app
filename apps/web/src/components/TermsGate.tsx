import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';
import { ACCURACY_POINTS } from '../legal/docs';
import { LEGAL } from '../legal/config';

/**
 * Shown on first run and whenever the Terms/Privacy version changes. The app stays blocked until
 * the user agrees; the accepted version and time are saved on the server as a record of consent.
 */
export function TermsGate() {
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const qc = useQueryClient();
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const { pathname } = useLocation();
  // The documents themselves stay readable (they open from this screen in a new tab).
  if (pathname === '/legal') return null;
  if (!me.data || me.data.termsVersion === LEGAL.VERSION) return null;
  const updated = !!me.data.termsVersion;
  const accept = async () => {
    setBusy(true); setErr(null);
    try { qc.setQueryData(['me'], await api.acceptTerms(LEGAL.VERSION)); }
    catch { setErr('Could not save. Is the app’s server running?'); }
    finally { setBusy(false); }
  };
  return (
    <div className="gate" role="dialog" aria-modal="true" aria-labelledby="gate-title">
      <div className="gate-card">
        <h2 id="gate-title">{updated ? 'We’ve updated our terms' : `Welcome to ${LEGAL.APP_NAME}`}</h2>
        <p className="muted">{updated ? 'Please review and accept the updated Terms of Service and Privacy Policy to keep using the app.' : 'Before you start, a few things worth knowing:'}</p>
        <ul className="gate-points">{ACCURACY_POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
        <label className="gate-check">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            I understand the above and agree to the <Link to="/legal?doc=terms" target="_blank" rel="noopener">Terms of Service</Link> and{' '}
            <Link to="/legal?doc=privacy" target="_blank" rel="noopener">Privacy Policy</Link>.
          </span>
        </label>
        {err && <div className="error-box" role="alert">{err}</div>}
        <button className="primary gate-go" disabled={!agree || busy} onClick={accept}>{busy ? 'Saving…' : 'Continue'}</button>
      </div>
    </div>
  );
}
