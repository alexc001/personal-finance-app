import { Legal } from './pages/Legal';
import { Activity } from './pages/Activity';
import { Setup } from './pages/Setup';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Overview } from './pages/Overview';
import { Dashboard } from './pages/Dashboard';
import { Accounts } from './pages/Accounts';
import { AccountDetail } from './pages/AccountDetail';
import { QuickUpdate } from './pages/QuickUpdate';
import { Settings } from './pages/Settings';
import { ComingSoon } from './pages/ComingSoon';
import { Simulator } from './pages/Simulator';
import { Budget } from './pages/Budget';
import { CashFlow } from './pages/CashFlow';
import { Loans } from './pages/Loans';
import { NetWorth } from './pages/NetWorth';
import { Review } from './pages/Review';
import { ImportCsv } from './pages/ImportCsv';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="overview" element={<Overview />} />
          <Route path="accounts" element={<Accounts />} />
          <Route path="accounts/update" element={<QuickUpdate />} />
          <Route path="accounts/:id" element={<AccountDetail />} />
          <Route path="settings" element={<Settings />} />
          <Route path="simulators" element={<Simulator />} />
          <Route path="budget" element={<Budget />} />
          <Route path="cash-flow" element={<CashFlow />} />
          <Route path="loans" element={<Loans />} />
          <Route path="net-worth" element={<NetWorth />} />
          <Route path="review" element={<Review />} />
          <Route path="legal" element={<Legal />} />
          <Route path="activity" element={<Activity />} />
          <Route path="setup" element={<Setup />} />
          <Route path="import" element={<ImportCsv />} />
          <Route path="*" element={<ComingSoon />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
