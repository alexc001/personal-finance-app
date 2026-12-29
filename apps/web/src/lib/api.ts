import type {
  CategoryDTO, CategoryInput, ImportBalancesInput, ImportExpensesInput, ReviewDTO, ReviewInput, TemplateDTO, TemplateInput, ExpenseDTO, ExpenseInput, IncomeDTO, IncomeInput, RecurringDTO, RecurringInput, ScenarioDTO, ScenarioInput,
  AccountDetailDTO, AccountDTO, AccountInput, AccountPatch, AccountTypeDTO, AccountTypeInput, BulkAccountsInput, BulkSnapshotInput,
  SnapshotDTO, SnapshotInput, TransactionInput, ActivityDTO, LedgerDTO, PendingPaycheckDTO, ReceiptInput, TransferInput,
  ClearableDTO, ReconcileInput, SetClearInput, CreditLimitInput, ContributionInput, DashboardPrefs } from '@pfa/core';

export class ApiError extends Error {
  constructor(public status: number, message: string, public issues: { path: string; message: string }[] = []) {
    super(message);
  }
  fieldError(path: string) {
    return this.issues.find((i) => i.path === path)?.message;
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  // Writes always go as JSON (even with no payload): the server refuses anything else, which blocks cross-site form posts.
  const write = method !== 'GET' && method !== 'DELETE';
  const res = await fetch(`/api${url}`, {
    method,
    headers: write ? { 'Content-Type': 'application/json' } : undefined,
    body: write ? JSON.stringify(body ?? {}) : undefined,
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? `Request failed (${res.status})`, data.issues);
  return data as T;
}

export const api = {
  me: () => request<{ termsVersion: string | null; termsAcceptedAt: string | null; dashboard: DashboardPrefs | null }>('GET', '/me'),
  saveDashboard: (b: DashboardPrefs) => request<DashboardPrefs>('PUT', '/me/dashboard', b),
  acceptTerms: (version: string) => request<{ termsVersion: string | null; termsAcceptedAt: string | null }>('POST', '/me/accept-terms', { version }),
  accountTypes: () => request<AccountTypeDTO[]>('GET', '/account-types'),
  createAccountType: (b: AccountTypeInput) => request<AccountTypeDTO>('POST', '/account-types', b),
  updateAccountType: (id: string, b: Partial<AccountTypeInput>) => request<AccountTypeDTO>('PATCH', `/account-types/${id}`, b),
  deleteAccountType: (id: string) => request<void>('DELETE', `/account-types/${id}`),

  accounts: () => request<AccountDTO[]>('GET', '/accounts'),
  account: (id: string) => request<AccountDetailDTO>('GET', `/accounts/${id}`),
  createAccount: (b: AccountInput) => request<AccountDetailDTO>('POST', '/accounts', b),
  createAccountsBulk: (b: BulkAccountsInput) => request<{ created: number; ids: string[] }>('POST', '/accounts/bulk', b),
  updateAccount: (id: string, b: AccountPatch) => request<AccountDetailDTO>('PATCH', `/accounts/${id}`, b),
  deleteAccount: (id: string) => request<void>('DELETE', `/accounts/${id}`),
  duplicateAccount: (id: string) => request<AccountDetailDTO>('POST', `/accounts/${id}/duplicate`),
  reorderAccounts: (ids: string[]) => request<void>('POST', '/accounts/reorder', { ids }),

  snapshots: () => request<SnapshotDTO[]>('GET', '/snapshots'),
  addSnapshot: (id: string, b: SnapshotInput) => request<AccountDetailDTO>('POST', `/accounts/${id}/snapshots`, b),
  bulkSnapshots: (b: BulkSnapshotInput) => request<{ updated: number }>('POST', '/snapshots/bulk', b),
  deleteSnapshot: (id: string) => request<void>('DELETE', `/snapshots/${id}`),

  addContribution: (id: string, b: ContributionInput) => request<void>('POST', `/accounts/${id}/contributions`, b),
  addTransaction: (id: string, b: TransactionInput) => request<AccountDetailDTO>('POST', `/accounts/${id}/transactions`, b),
  deleteTransaction: (id: string) => request<void>('DELETE', `/transactions/${id}`),

  income: () => request<IncomeDTO[]>('GET', '/income'),
  createIncome: (b: IncomeInput) => request<IncomeDTO>('POST', '/income', b),
  updateIncome: (id: string, b: Partial<IncomeInput>) => request<IncomeDTO>('PATCH', `/income/${id}`, b),
  deleteIncome: (id: string) => request<void>('DELETE', `/income/${id}`),
  categories: () => request<CategoryDTO[]>('GET', '/categories'),
  createCategory: (b: CategoryInput) => request<CategoryDTO>('POST', '/categories', b),
  updateCategory: (id: string, b: Partial<CategoryInput>) => request<CategoryDTO>('PATCH', `/categories/${id}`, b),
  deleteCategory: (id: string) => request<void>('DELETE', `/categories/${id}`),
  recurring: () => request<RecurringDTO[]>('GET', '/recurring'),
  createRecurring: (b: RecurringInput) => request<RecurringDTO>('POST', '/recurring', b),
  updateRecurring: (id: string, b: Partial<RecurringInput>) => request<RecurringDTO>('PATCH', `/recurring/${id}`, b),
  deleteRecurring: (id: string) => request<void>('DELETE', `/recurring/${id}`),
  expenses: (from: string, to: string) => request<ExpenseDTO[]>('GET', `/expenses?from=${from}&to=${to}`),
  createExpense: (b: ExpenseInput) => request<ExpenseDTO>('POST', '/expenses', b),
  deleteExpense: (id: string) => request<void>('DELETE', `/expenses/${id}`),
  updateExpense: (id: string, b: Partial<ExpenseInput>) => request<ExpenseDTO>('PATCH', `/expenses/${id}`, b),
  activity: (q: { from?: string; to?: string; accountId?: string } = {}) =>
    request<ActivityDTO[]>('GET', `/activity?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]).toString()}`),
  transfer: (b: TransferInput) => request<LedgerDTO>('POST', '/transfers', b),
  receipt: (b: ReceiptInput) => request<LedgerDTO>('POST', '/receipts', b),
  paychecks: (incomeId?: string) => request<LedgerDTO[]>('GET', `/paychecks${incomeId ? `?incomeId=${incomeId}` : ''}`),
  pendingPaychecks: () => request<PendingPaycheckDTO[]>('GET', '/paychecks/pending'),
  skipPaycheck: (incomeId: string, payDate: string) => request<void>('POST', '/paychecks/skip', { incomeId, payDate }),
  updateLedger: (id: string, b: { amountCents?: number; occurredOn?: string; note?: string | null; description?: string | null }) => request<LedgerDTO>('PATCH', `/ledger/${id}`, b),
  deleteLedger: (id: string) => request<void>('DELETE', `/ledger/${id}`),
  clearables: (accountId: string) => request<ClearableDTO[]>('GET', `/accounts/${accountId}/clearables`),
  reconcile: (accountId: string, b: ReconcileInput) => request<void>('POST', `/accounts/${accountId}/reconcile`, b),
  setClear: (b: SetClearInput) => request<void>('POST', '/clear', b),
  addCreditLimit: (accountId: string, b: CreditLimitInput) => request<void>('POST', `/accounts/${accountId}/limits`, b),
  deleteCreditLimit: (id: string) => request<void>('DELETE', `/limits/${id}`),
  scenarios: () => request<ScenarioDTO[]>('GET', '/scenarios'),
  createScenario: (b: ScenarioInput) => request<ScenarioDTO>('POST', '/scenarios', b),
  updateScenario: (id: string, b: Partial<ScenarioInput>) => request<ScenarioDTO>('PATCH', `/scenarios/${id}`, b),
  deleteScenario: (id: string) => request<void>('DELETE', `/scenarios/${id}`),
  backups: () => request<{ dir: string; latest: { file: string; at: string } | null }>('GET', '/backups'),
  backupNow: () => request<{ file: string; dir: string }>('POST', '/backups'),
  templates: () => request<TemplateDTO[]>('GET', '/templates'),
  createTemplate: (b: TemplateInput) => request<TemplateDTO>('POST', '/templates', b),
  deleteTemplate: (id: string) => request<void>('DELETE', `/templates/${id}`),
  reviews: () => request<ReviewDTO[]>('GET', '/reviews'),
  createReview: (b: ReviewInput) => request<ReviewDTO>('POST', '/reviews', b),
  importExpenses: (b: ImportExpensesInput) => request<{ imported: number; categoriesCreated: number }>('POST', '/import/expenses', b),
  importBalances: (b: ImportBalancesInput) => request<{ imported: number; accounts: number }>('POST', '/import/balances', b),
  restore: (file: unknown) => request<{ restored: Record<string, number> }>('POST', '/import', file),
};
