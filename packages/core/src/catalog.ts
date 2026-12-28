/**
 * Built-in account types. These are copied into each user's account_types table when the
 * user is created, so every account has a real foreign key and users can add their own types.
 */
export const ACCOUNT_CLASSES = ['asset', 'liability'] as const;
export type AccountClass = (typeof ACCOUNT_CLASSES)[number];

export const ACCOUNT_CATEGORIES = ['cash', 'investment', 'retirement', 'other_asset', 'debt'] as const;
export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number];

/**
 * How the account's rate should be read:
 *  - apy:              a stated yield the institution pays (savings, CD). Close to guaranteed.
 *  - expected_return:  a hypothetical market return the user assumes. Never guaranteed.
 *  - interest_charged: interest the user pays on debt.
 *  - none:             no rate.
 */
export const RATE_KINDS = ['apy', 'expected_return', 'interest_charged', 'none'] as const;
export type RateKind = (typeof RATE_KINDS)[number];

export const CATEGORY_LABEL: Record<AccountCategory, string> = {
  cash: 'Cash',
  investment: 'Investments',
  retirement: 'Retirement',
  other_asset: 'Other assets',
  debt: 'Debt',
};

export const CATEGORY_CLASS: Record<AccountCategory, AccountClass> = {
  cash: 'asset',
  investment: 'asset',
  retirement: 'asset',
  other_asset: 'asset',
  debt: 'liability',
};

export interface BuiltinType {
  key: string;
  label: string;
  category: AccountCategory;
  rateKind: RateKind;
  /** Days per year used for daily interest. Federal student loans use 365.25. */
  dayCount: 365 | 365.25;
}

export const BUILTIN_TYPES: BuiltinType[] = [
  { key: 'checking', label: 'Checking', category: 'cash', rateKind: 'apy', dayCount: 365 },
  { key: 'savings', label: 'Savings', category: 'cash', rateKind: 'apy', dayCount: 365 },
  { key: 'hysa', label: 'High-yield savings', category: 'cash', rateKind: 'apy', dayCount: 365 },
  { key: 'money_market', label: 'Money market', category: 'cash', rateKind: 'apy', dayCount: 365 },
  { key: 'cd', label: 'Certificate of deposit', category: 'cash', rateKind: 'apy', dayCount: 365 },
  { key: 'brokerage', label: 'Taxable brokerage', category: 'investment', rateKind: 'expected_return', dayCount: 365 },
  { key: 'roth_ira', label: 'Roth IRA', category: 'retirement', rateKind: 'expected_return', dayCount: 365 },
  { key: 'traditional_ira', label: 'Traditional IRA', category: 'retirement', rateKind: 'expected_return', dayCount: 365 },
  { key: '401k', label: '401(k)', category: 'retirement', rateKind: 'expected_return', dayCount: 365 },
  { key: '403b', label: '403(b)', category: 'retirement', rateKind: 'expected_return', dayCount: 365 },
  { key: 'hsa', label: 'HSA', category: 'retirement', rateKind: 'expected_return', dayCount: 365 },
  { key: 'other_asset', label: 'Other asset', category: 'other_asset', rateKind: 'none', dayCount: 365 },
  { key: 'student_loan_federal', label: 'Student loan (federal)', category: 'debt', rateKind: 'interest_charged', dayCount: 365.25 },
  { key: 'student_loan_private', label: 'Student loan (private)', category: 'debt', rateKind: 'interest_charged', dayCount: 365 },
  { key: 'personal_loan', label: 'Personal loan', category: 'debt', rateKind: 'interest_charged', dayCount: 365 },
  { key: 'auto_loan', label: 'Auto loan', category: 'debt', rateKind: 'interest_charged', dayCount: 365 },
  { key: 'mortgage', label: 'Mortgage', category: 'debt', rateKind: 'interest_charged', dayCount: 365 },
  { key: 'credit_card', label: 'Credit card', category: 'debt', rateKind: 'interest_charged', dayCount: 365 },
  { key: 'other_debt', label: 'Other debt', category: 'debt', rateKind: 'interest_charged', dayCount: 365 },
];
