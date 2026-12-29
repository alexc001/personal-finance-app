import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { TermsGate } from './TermsGate';
import { Ambient } from './Ambient';
import { useAddTransaction } from './TransactionDialog';
import { Icon } from './Icon';
import { useTheme } from '../lib/theme';
import { SupportButtons } from './Support';
import { PUBLISHER } from '../lib/support';

export const NAV: { to: string; label: string; icon: string; end?: boolean; soon?: string }[] = [
  { to: '/', label: 'Dashboard', icon: 'dashboard', end: true },
  { to: '/overview', label: 'Overview', icon: 'overview' },
  { to: '/accounts', label: 'Accounts', icon: 'accounts' },
  { to: '/budget', label: 'Budget', icon: 'budget' },
  { to: '/cash-flow', label: 'Income & Bills', icon: 'income' },
  { to: '/loans', label: 'Loans', icon: 'loans' },
  { to: '/simulators', label: 'Simulators', icon: 'simulators' },
  { to: '/net-worth', label: 'Net Worth & Reports', icon: 'networth' },
  { to: '/activity', label: 'Transactions', icon: 'receipt' },
  { to: '/review', label: 'Monthly review', icon: 'refresh' },
  { to: '/import', label: 'Import', icon: 'upload' },
  { to: '/settings', label: 'Settings', icon: 'settings' },
];

export function Layout() {
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useTheme();
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);
  const addTxn = useAddTransaction();
  const isDark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);

  return (
    <div className={`shell${open ? ' nav-open' : ''}`}>
      <Ambient />
      <aside className="sidebar" aria-label="Main navigation">
        <div className="brand">
          <span className="brand-mark">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 17l5-6 4 3 7-9" /></svg>
          </span>
          Personal Finance
        </div>
        <button className="primary add-txn" onClick={() => addTxn()}><Icon name="plus" size={18} /> Add transaction</button>
        <nav className="nav">
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
              <Icon name={n.icon} />
              {n.label}
              {n.soon && <span className="soon">{n.soon}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className="ghost" onClick={() => setTheme(isDark ? 'light' : 'dark')} aria-label="Switch light or dark mode">
            <Icon name={isDark ? 'sun' : 'moon'} /> {isDark ? 'Light mode' : 'Dark mode'}
          </button>
          <SupportButtons />
          <span className="small muted">Free &amp; open source · stored on this computer · by {PUBLISHER}</span>
          <nav className="legal-links small" aria-label="Legal">
            <NavLink to="/legal?doc=terms">Terms</NavLink> · <NavLink to="/legal?doc=privacy">Privacy</NavLink> · <NavLink to="/legal?doc=accuracy">Not financial advice</NavLink> · <NavLink to="/legal?doc=license">GPL-3.0</NavLink>
          </nav>
        </div>
      </aside>
      <div>
        <div className="topbar-mobile">
          <button className="icon ghost" onClick={() => setOpen(!open)} aria-label="Open menu"><Icon name="menu" /></button>
          <strong>Personal Finance</strong>
        </div>
        <main className="main">
          <Outlet />
          <TermsGate />
          <button className="fab" onClick={() => addTxn()} aria-label="Add transaction"><Icon name="plus" size={26} /></button>
        </main>
      </div>
    </div>
  );
}
