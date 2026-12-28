import { z } from 'zod';
import { ACCOUNT_CATEGORIES, RATE_KINDS, type AccountCategory, type AccountClass, type RateKind } from './catalog';
import { FREQUENCIES, type Frequency } from './frequency';
import { BUDGET_GROUPS, type BudgetGroup } from './calc/budget';
import { isISODate } from './dates';

/** Shared request validation. The server rejects anything that does not match; the web app uses the same rules in forms. */

const isoDate = z.string().refine(isISODate, 'Expected a date as YYYY-MM-DD');
const cents = z.number().int().min(-1e13).max(1e13);
const nonNegCents = z.number().int().min(0).max(1e13);
const ppm = z.number().int().min(0).max(1_000_000); // 0%..100%
const text = (max: number) => z.string().trim().max(max);

export const accountInputSchema = z.object({
  typeId: z.string().uuid(),
  name: text(80).min(1, 'Name is required'),
  institution: text(80).nullish(),
  ratePpm: ppm.nullish(),
  contributionCents: nonNegCents.default(0),
  contributionFrequency: z.enum(FREQUENCIES).default('none'),
  employerContributionCents: nonNegCents.default(0),
  openedOn: isoDate.nullish(),
  notes: text(2000).nullish(),
  /** Credit cards only. */
  creditLimitCents: nonNegCents.nullish(),
  statementDay: z.number().int().min(1).max(31).nullish(),
  dueDay: z.number().int().min(1).max(31).nullish(),
  /** Intro/promo APR (e.g. 0%) and the date it ends. */
  promoRatePpm: ppm.nullish(),
  promoEndsOn: isoDate.nullish(),
  /** Fees. 0 means "checked, no fee"; null means not reviewed yet. */
  annualFeeCents: nonNegCents.nullish(),
  monthlyFeeCents: nonNegCents.nullish(),
  lateFeeCents: nonNegCents.nullish(),
  overdraftFeeCents: nonNegCents.nullish(),
  /** Debts: the date you plan to have it paid off. */
  payoffTargetOn: isoDate.nullish(),
  /** One emoji (or up to two letters) shown next to the account. Null = the type's default. */
  icon: z.string().trim().max(16).nullish(),
  /** Debts: loan terms. */
  originalPrincipalCents: nonNegCents.nullish(),
  minPaymentCents: nonNegCents.nullish(),
  termMonths: z.number().int().min(1).max(600).nullish(),
  /** Only used on create: the opening balance becomes the first history entry. */
  initialBalanceCents: nonNegCents.optional(),
  initialBalanceAsOf: isoDate.optional(),
  /** Only used on create, investment/retirement: money put in to date (yours and employer's). */
  initialContributedCents: nonNegCents.nullish(),
  initialEmployerContributedCents: nonNegCents.nullish(),
});
export type AccountInput = z.input<typeof accountInputSchema>;

/** Quick setup: many accounts in one request. */
export const bulkAccountsSchema = z.object({ items: z.array(accountInputSchema).min(1).max(300) });
export type BulkAccountsInput = z.input<typeof bulkAccountsSchema>;

export const accountPatchSchema = accountInputSchema
  .omit({ initialBalanceCents: true, initialBalanceAsOf: true, initialContributedCents: true, initialEmployerContributedCents: true })
  .partial();
export type AccountPatch = z.input<typeof accountPatchSchema>;

export const snapshotInputSchema = z.object({
  asOf: isoDate,
  balanceCents: nonNegCents,
  note: text(500).nullish(),
  /** Investment/retirement: money put in to date. Omit to carry the previous figures forward. */
  contributedCents: nonNegCents.nullish(),
  employerContributedCents: nonNegCents.nullish(),
});
export type SnapshotInput = z.input<typeof snapshotInputSchema>;

export const bulkSnapshotSchema = z.object({
  asOf: isoDate,
  items: z
    .array(z.object({ accountId: z.string().uuid(), balanceCents: nonNegCents }))
    .min(1)
    .max(500),
});
export type BulkSnapshotInput = z.input<typeof bulkSnapshotSchema>;

export const TRANSACTION_KINDS = ['deposit', 'withdrawal', 'contribution', 'employer_contribution', 'interest', 'fee', 'payment'] as const;
export type TransactionKind = (typeof TRANSACTION_KINDS)[number];
export const TRANSACTION_LABEL: Record<TransactionKind, string> = {
  deposit: 'Deposit',
  withdrawal: 'Withdrawal',
  contribution: 'Contribution',
  employer_contribution: 'Employer contribution',
  interest: 'Interest / dividends',
  fee: 'Fee',
  payment: 'Payment',
};
/** +1 if the transaction raises an asset balance, -1 if it lowers it. For debts the sign is flipped by the caller. */
export const TRANSACTION_SIGN: Record<TransactionKind, 1 | -1> = {
  deposit: 1,
  withdrawal: -1,
  contribution: 1,
  employer_contribution: 1,
  interest: 1,
  fee: -1,
  payment: -1,
};

/** How a transaction moves the money-put-in totals of an investment/retirement account. */
export function contributionDelta(kind: TransactionKind, amountCents: number): { you: number; employer: number } {
  if (kind === 'deposit' || kind === 'contribution') return { you: amountCents, employer: 0 };
  if (kind === 'employer_contribution') return { you: 0, employer: amountCents };
  if (kind === 'withdrawal') return { you: -amountCents, employer: 0 };
  return { you: 0, employer: 0 }; // interest, dividends, fees are growth, not money put in
}

/** How a transaction moves the stored balance. Debts are stored as positive balances, so a payment lowers them. */
export function balanceDelta(kind: TransactionKind, accountClass: AccountClass, amountCents: number): number {
  if (accountClass === 'asset') return TRANSACTION_SIGN[kind] * amountCents;
  const liabilitySign: Record<TransactionKind, 1 | -1> = {
    deposit: -1, contribution: -1, employer_contribution: -1, payment: -1,
    withdrawal: 1, interest: 1, fee: 1,
  };
  return liabilitySign[kind] * amountCents;
}

export const transactionInputSchema = z.object({
  occurredOn: isoDate,
  kind: z.enum(TRANSACTION_KINDS),
  amountCents: z.number().int().positive().max(1e13),
  note: text(500).nullish(),
  /** When true the server also records a new balance (current balance ± amount) dated occurredOn. */
  applyToBalance: z.boolean().default(false),
});
export type TransactionInput = z.input<typeof transactionInputSchema>;

/** EMPLOYER_MATCH: 'match' = employer puts in exactly what you do; 'custom' = you enter both; 'none' = no employer money. */
export const EMPLOYER_MATCH = ['match', 'custom', 'none'] as const;
export type EmployerMatch = (typeof EMPLOYER_MATCH)[number];

/** One contribution to a retirement/investment account: your part and (optionally) your employer's, logged together. */
export const contributionInputSchema = z.object({
  occurredOn: isoDate,
  youCents: z.number().int().min(0).max(1e13),
  employerCents: z.number().int().min(0).max(1e13).default(0),
  /** Remembered on the account so the next contribution starts the same way. */
  employerMatch: z.enum(EMPLOYER_MATCH).nullish(),
  note: text(500).nullish(),
}).refine((v) => v.youCents + (v.employerCents ?? 0) > 0, { message: 'Enter an amount above zero', path: ['youCents'] });
export type ContributionInput = z.input<typeof contributionInputSchema>;

export const accountTypeInputSchema = z.object({
  label: text(60).min(1, 'Name is required'),
  category: z.enum(ACCOUNT_CATEGORIES),
  rateKind: z.enum(RATE_KINDS),
});
export type AccountTypeInput = z.input<typeof accountTypeInputSchema>;

export { cents as centsSchema, isoDate as isoDateSchema };

// ---- Response shapes (what the API returns) ----

export interface AccountTypeDTO {
  id: string;
  key: string | null;
  label: string;
  class: AccountClass;
  category: AccountCategory;
  rateKind: RateKind;
  dayCount: number;
  isBuiltin: boolean;
  accountCount: number;
}

export interface AccountDTO {
  id: string;
  typeId: string;
  name: string;
  institution: string | null;
  ratePpm: number | null;
  contributionCents: number;
  contributionFrequency: Frequency;
  employerContributionCents: number;
  /** How your employer's money usually comes in (asked on the first contribution). */
  employerMatch: EmployerMatch | null;
  openedOn: string | null;
  notes: string | null;
  balanceCents: number;
  balanceAsOf: string | null;
  /** Signed amount of the balance that hasn't cleared at the bank yet; the bank shows balanceCents − pendingCents. */
  pendingCents: number;
  pendingCount: number;
  /** Money put in to date (from the latest balance entry). Null when not tracked. */
  contributedCents: number | null;
  employerContributedCents: number | null;
  creditLimitCents: number | null;
  statementDay: number | null;
  dueDay: number | null;
  promoRatePpm: number | null;
  promoEndsOn: string | null;
  annualFeeCents: number | null;
  monthlyFeeCents: number | null;
  lateFeeCents: number | null;
  overdraftFeeCents: number | null;
  /** Set when the user confirmed the fee fields for this account type. */
  feesReviewedOn: string | null;
  payoffTargetOn: string | null;
  icon: string | null;
  originalPrincipalCents: number | null;
  minPaymentCents: number | null;
  termMonths: number | null;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface SnapshotDTO {
  id: string;
  accountId: string;
  asOf: string;
  balanceCents: number;
  source: 'manual' | 'bulk' | 'opening' | 'transaction' | 'import' | 'ledger';
  /** True for points calculated from transactions rather than a balance you entered. */
  derived?: boolean;
  contributedCents: number | null;
  employerContributedCents: number | null;
  note: string | null;
  createdAt: string;
}

export interface TransactionDTO {
  id: string;
  accountId: string;
  occurredOn: string;
  kind: TransactionKind;
  amountCents: number;
  note: string | null;
  createdAt: string;
}

export interface AccountDetailDTO extends AccountDTO {
  snapshots: SnapshotDTO[];
  transactions: TransactionDTO[];
  /** Credit limit changes, oldest first (cards and lines of credit). */
  limits: CreditLimitDTO[];
}

// ---- Credit limit history ----

export const creditLimitInputSchema = z.object({
  limitCents: nonNegCents,
  effectiveOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD'),
  note: z.string().trim().max(200).nullish(),
});
export type CreditLimitInput = z.input<typeof creditLimitInputSchema>;
export interface CreditLimitDTO { id: string; accountId: string; limitCents: number; effectiveOn: string; note: string | null; createdAt: string }

/** The limit in force on a date (the latest change on or before it), or null before the first one. */
export function limitOn(limits: Pick<CreditLimitDTO, 'limitCents' | 'effectiveOn'>[], on: string): number | null {
  let v: number | null = null;
  for (const l of [...limits].sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn))) {
    if (l.effectiveOn <= on) v = l.limitCents;
  }
  return v;
}

// ---- Phase 2: simulator scenarios, income, budget ----

export const projectionInputSchema = z.object({
  initialCents: nonNegCents,
  annualRatePpm: z.number().int().min(0).max(500_000),
  rateKind: z.enum(['guaranteed', 'estimate']),
  contributionCents: nonNegCents,
  contributionFrequency: z.enum(FREQUENCIES),
  employerContributionCents: nonNegCents,
  annualIncreasePpm: z.number().int().min(0).max(500_000),
  years: z.number().min(1).max(60),
  oneTime: z.array(z.object({ month: z.number().int().min(1).max(720), amountCents: cents, label: text(60).optional() })).max(50),
  withdrawal: z.object({ startYear: z.number().int().min(0).max(60), monthlyCents: nonNegCents }).nullish(),
  rangePpm: z.number().int().min(0).max(100_000).default(20_000),
});
export type ProjectionInputDTO = z.input<typeof projectionInputSchema>;

export const scenarioInputSchema = z.object({
  name: text(80).min(1, 'Name is required'),
  accountId: z.string().uuid().nullish(),
  inputs: projectionInputSchema,
});
export type ScenarioInput = z.input<typeof scenarioInputSchema>;
export interface ScenarioDTO { id: string; name: string; accountId: string | null; inputs: z.output<typeof projectionInputSchema>; createdAt: string; updatedAt: string }

export const incomeInputSchema = z.object({
  name: text(80).min(1, 'Name is required'),
  amountCents: nonNegCents,
  frequency: z.enum(FREQUENCIES),
  nextPayOn: isoDate.nullish(),
  notes: text(500).nullish(),
  /** Account the pay lands in. When set, paydays are tracked against it. */
  accountId: z.string().uuid().nullish(),
  /** The amount changes each time: amountCents is then the minimum you can count on, and each payday asks for the real amount. */
  varies: z.boolean().optional(),
});
export type IncomeInput = z.input<typeof incomeInputSchema>;
export interface IncomeDTO {
  id: string; name: string; amountCents: number; frequency: Frequency; nextPayOn: string | null; notes: string | null; createdAt: string;
  accountId: string | null; varies: boolean; postedThrough: string | null;
}

export const categoryInputSchema = z.object({
  name: text(60).min(1, 'Name is required'),
  group: z.enum(BUDGET_GROUPS),
  monthlyBudgetCents: nonNegCents.nullish(),
  icon: z.string().trim().max(16).nullish(),
});
export type CategoryInput = z.input<typeof categoryInputSchema>;
export interface CategoryDTO { id: string; name: string; group: BudgetGroup; monthlyBudgetCents: number | null; icon: string | null; sortOrder: number; isDefault: boolean }

export const recurringInputSchema = z.object({
  name: text(80).min(1, 'Name is required'),
  categoryId: z.string().uuid(),
  amountCents: nonNegCents,
  frequency: z.enum(FREQUENCIES),
  nextDueOn: isoDate.nullish(),
  autopay: z.boolean().default(false),
  notes: text(500).nullish(),
  /** Account the bill is paid from (checking, or a card it's charged to). When set, each due date is recorded automatically. */
  accountId: z.string().uuid().nullish(),
  /** For a loan or card payment: the account it pays down. */
  payToAccountId: z.string().uuid().nullish(),
  /** One payment that covers several loans (e.g. all your Edfinancial loans): it's split across them. */
  payToAccountIds: z.array(z.string().uuid()).max(50).nullish(),
});
export type RecurringInput = z.input<typeof recurringInputSchema>;
export interface RecurringDTO {
  id: string; name: string; categoryId: string; amountCents: number; frequency: Frequency; nextDueOn: string | null; autopay: boolean; notes: string | null;
  accountId: string | null; payToAccountId: string | null; payToAccountIds: string[] | null; postedThrough: string | null;
}

/** The accounts a bill pays down (none for an ordinary bill). */
export function billTargets(b: { payToAccountId: string | null; payToAccountIds?: string[] | null }): string[] {
  if (b.payToAccountIds?.length) return b.payToAccountIds;
  return b.payToAccountId ? [b.payToAccountId] : [];
}

export const expenseInputSchema = z.object({
  categoryId: z.string().uuid().nullish(),
  occurredOn: isoDate,
  amountCents: z.number().int().positive().max(1e13),
  note: text(200).nullish(),
  /** Where it was bought ("Trader Joe's"). */
  merchant: text(120).nullish(),
  /** Account it was paid with. When set, that account's balance moves. */
  accountId: z.string().uuid().nullish(),
});
export type ExpenseInput = z.input<typeof expenseInputSchema>;
export interface ExpenseDTO { id: string; categoryId: string | null; occurredOn: string; amountCents: number; note: string | null; merchant: string | null; accountId: string | null; createdAt: string }

// ---- Phase 5: templates, reviews, CSV import ----

export const templateInputSchema = z.object({
  name: text(60).min(1, 'Name is required'),
  categoryId: z.string().uuid().nullish(),
  amountCents: z.number().int().positive().max(1e13),
});
export type TemplateInput = z.input<typeof templateInputSchema>;
export interface TemplateDTO { id: string; name: string; categoryId: string | null; amountCents: number; createdAt: string }

export const reviewInputSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/, 'Expected YYYY-MM'),
  netWorthCents: cents,
  notes: text(2000).nullish(),
});
export type ReviewInput = z.input<typeof reviewInputSchema>;
export interface ReviewDTO { id: string; month: string; netWorthCents: number; notes: string | null; createdAt: string }

export const importExpensesSchema = z.object({
  rows: z.array(z.object({
    occurredOn: isoDate,
    amountCents: z.number().int().positive().max(1e13),
    category: text(60).nullish(),
    note: text(200).nullish(),
    merchant: text(120).nullish(),
  })).min(1).max(5000),
  /** Account the purchases were made with (e.g. the card a statement belongs to). */
  accountId: z.string().uuid().nullish(),
  /** Unknown category names become new Variable categories instead of "Uncategorized". */
  createCategories: z.boolean().default(false),
});
export type ImportExpensesInput = z.input<typeof importExpensesSchema>;

export const importBalancesSchema = z.object({
  rows: z.array(z.object({ asOf: isoDate, account: text(80).min(1), balanceCents: nonNegCents })).min(1).max(5000),
});
export type ImportBalancesInput = z.input<typeof importBalancesSchema>;


// ---- Dashboard layout (per user) ----

/** The numbers the dashboard's top strip can show. */
export const DASH_METRICS = [
  'net_worth', 'cash', 'debt', 'invested', 'left_month', 'spent_month', 'bills_month', 'interest_day', 'credit_used',
  'savings_rate', 'income_year', 'expenses_year', 'saved_year',
] as const;
export type DashMetric = (typeof DASH_METRICS)[number];
export const DEFAULT_DASH_METRICS: DashMetric[] = ['net_worth', 'cash', 'debt', 'left_month'];

export const dashboardPrefsSchema = z.object({
  /** Up to 4 accounts shown as cards, in order. Empty = picked automatically. */
  pins: z.array(z.string().uuid()).max(4),
  metrics: z.array(z.enum(DASH_METRICS)).min(1).max(4),
});
export type DashboardPrefs = z.output<typeof dashboardPrefsSchema>;
