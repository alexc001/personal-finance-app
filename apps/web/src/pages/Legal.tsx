import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Markdown } from '../components/Markdown';
import { ACCURACY_POINTS, LICENSE_TEXT, PRIVACY_MD, TERMS_MD } from '../legal/docs';
import { LEGAL } from '../legal/config';

const TABS = [
  { key: 'terms', label: 'Terms of Service' },
  { key: 'privacy', label: 'Privacy Policy' },
  { key: 'accuracy', label: 'Not connected to your bank' },
  { key: 'license', label: 'Open source license' },
] as const;
type Tab = (typeof TABS)[number]['key'];

export function Legal() {
  const [params, setParams] = useSearchParams();
  const initial = (params.get('doc') as Tab) || 'terms';
  const [tab, setTab] = useState<Tab>(TABS.some((t) => t.key === initial) ? initial : 'terms');
  const pick = (t: Tab) => { setTab(t); setParams({ doc: t }, { replace: true }); };
  return (
    <>
      <div className="page-head">
        <div><h1>Legal</h1><p>Version {LEGAL.VERSION} · effective {LEGAL.EFFECTIVE_DATE}</p></div>
      </div>
      <div className="seg legal-tabs" role="tablist" aria-label="Document">
        {TABS.map((t) => <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => pick(t.key)}>{t.label}</button>)}
      </div>
      <div className="card legal-doc">
        {tab === 'terms' && <Markdown source={TERMS_MD} />}
        {tab === 'privacy' && <Markdown source={PRIVACY_MD} />}
        {tab === 'license' && (
          <div className="prose">
            <h1>Open source</h1>
            <p>{LEGAL.APP_NAME} is free software, copyright © 2026 {LEGAL.COMPANY}. You can redistribute it and/or modify it under the terms of the GNU General Public License, version 3, as published by the Free Software Foundation.</p>
            <p>It is distributed in the hope that it will be useful, but <b>without any warranty</b>, without even the implied warranty of merchantability or fitness for a particular purpose. The full license is below.</p>
            <pre className="license-text">{LICENSE_TEXT}</pre>
          </div>
        )}
        {tab === 'accuracy' && (
          <div className="prose">
            <h1>Why your numbers might not match your bank</h1>
            <p>This app deliberately doesn’t connect to your bank. You never hand over bank passwords, and no aggregator copies your transactions. The trade-off is that the app only knows what you tell it.</p>
            <ul>{ACCURACY_POINTS.map((p) => <li key={p}>{p}</li>)}</ul>
            <h2>Keeping it accurate</h2>
            <ul>
              <li>Update balances once a month. The monthly review walks you through it in a few minutes.</li>
              <li>Import your statement PDFs: the reader pulls out the balance, rate, due date and transactions for you to check.</li>
              <li>Before paying a bill or making a decision, confirm the amount and date with your institution.</li>
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
