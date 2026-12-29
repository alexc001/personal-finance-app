import { useLocation } from 'react-router-dom';
import { NAV } from '../components/Layout';

const WHAT: Record<string, string> = {
  '/budget': 'Monthly budgets, category limits, weekly allowances and the "safe to spend" number.',
  '/cash-flow': 'Income sources with pay schedules and recurring bills.',
  '/loans': 'Your Loan Interest Watch, built in: daily interest, payoff plans and extra-payment simulations, feeding net worth.',
  '/simulators': 'Growth simulator for savings and investments, with guaranteed APY kept separate from assumed returns.',
  '/net-worth': 'Full net worth history, monthly and yearly change, savings rate and debt-to-asset trends.',
};

export function ComingSoon() {
  const { pathname } = useLocation();
  const item = NAV.find((n) => n.to === pathname);
  return (
    <>
      <div className="page-head"><div><h1>{item?.label ?? 'Coming soon'}</h1></div></div>
      <div className="card empty">
        <span className="tag" style={{ marginBottom: 12 }}>{item?.soon}</span>
        <p style={{ maxWidth: 520, margin: '0 auto' }}>{WHAT[pathname] ?? 'This section is planned.'}</p>
      </div>
    </>
  );
}
