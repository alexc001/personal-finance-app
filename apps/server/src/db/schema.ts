import { sql } from 'drizzle-orm';
import {
  bigint, boolean, check, date, index, integer, jsonb, pgEnum, pgTable, real, smallint, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';
import { EMPLOYER_MATCH, ACCOUNT_CATEGORIES, ACCOUNT_CLASSES, BUDGET_GROUPS, FREQUENCIES, LEDGER_KINDS, RATE_KINDS, TRANSACTION_KINDS } from '@pfa/core';

/**
 * One Postgres schema for both local (PGlite, embedded) and hosted (any Postgres) modes.
 *
 * Rules that keep this SaaS-ready:
 *  - Every user-owned row carries user_id, and every query filters on it (see services/).
 *  - Money is bigint cents. Rates are integer ppm. No floats in storage.
 *  - Balances are never overwritten: balance_snapshots is append-only history.
 *    accounts.balance_cents is a cached copy of the latest snapshot, updated in the same transaction.
 */

const money = (name: string) => bigint(name, { mode: 'number' });
const created = () => timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow();
const updated = () => timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow();

export const accountClass = pgEnum('account_class', ACCOUNT_CLASSES);
export const accountCategory = pgEnum('account_category', ACCOUNT_CATEGORIES);
export const rateKind = pgEnum('rate_kind', RATE_KINDS);
export const frequency = pgEnum('frequency', FREQUENCIES);
export const snapshotSource = pgEnum('snapshot_source', ['manual', 'bulk', 'opening', 'transaction', 'import']);
export const transactionKind = pgEnum('transaction_kind', TRANSACTION_KINDS);

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').unique(),
  displayName: text('display_name'),
  /** Version of the Terms/Privacy the user last accepted, and when (a record of consent). */
  termsVersion: text('terms_version'),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true, mode: 'string' }),
  /** Dashboard layout: which accounts are pinned and which numbers the top strip shows. */
  dashboard: jsonb('dashboard').$type<{ pins: string[]; metrics: string[] }>(),
  createdAt: created(),
});

export const accountTypes = pgTable(
  'account_types',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** Stable key for built-ins (e.g. "roth_ira"); null for custom types. */
    key: text('key'),
    label: text('label').notNull(),
    class: accountClass('class').notNull(),
    category: accountCategory('category').notNull(),
    rateKind: rateKind('rate_kind').notNull(),
    dayCount: real('day_count').notNull().default(365),
    isBuiltin: boolean('is_builtin').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: created(),
  },
  (t) => [index('account_types_user_idx').on(t.userId)],
);

export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    typeId: uuid('type_id').notNull().references(() => accountTypes.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    institution: text('institution'),
    ratePpm: integer('rate_ppm'),
    contributionCents: money('contribution_cents').notNull().default(0),
    contributionFrequency: frequency('contribution_frequency').notNull().default('none'),
    employerContributionCents: money('employer_contribution_cents').notNull().default(0),
    employerMatch: text('employer_match', { enum: EMPLOYER_MATCH }),
    openedOn: date('opened_on', { mode: 'string' }),
    notes: text('notes'),
    balanceCents: money('balance_cents').notNull().default(0),
    balanceAsOf: date('balance_as_of', { mode: 'string' }),
    /** Part of the balance that hasn't cleared at the bank yet (signed), and how many items. */
    pendingCents: money('pending_cents').notNull().default(0),
    pendingCount: integer('pending_count').notNull().default(0),
    /** Cached from the latest snapshot, like balance_cents. */
    contributedCents: money('contributed_cents'),
    employerContributedCents: money('employer_contributed_cents'),
    /** Credit cards. Days are day-of-month (1–31; short months clamp to their last day). */
    creditLimitCents: money('credit_limit_cents'),
    statementDay: smallint('statement_day'),
    dueDay: smallint('due_day'),
    /** Intro/promo APR (often 0%) and when it ends. */
    promoRatePpm: integer('promo_rate_ppm'),
    promoEndsOn: date('promo_ends_on', { mode: 'string' }),
    /** Fees: 0 = checked, none; null = not reviewed. */
    annualFeeCents: money('annual_fee_cents'),
    monthlyFeeCents: money('monthly_fee_cents'),
    lateFeeCents: money('late_fee_cents'),
    overdraftFeeCents: money('overdraft_fee_cents'),
    feesReviewedOn: date('fees_reviewed_on', { mode: 'string' }),
    /** Debts: planned payoff date. */
    payoffTargetOn: date('payoff_target_on', { mode: 'string' }),
    icon: text('icon'),
    /** Debts: loan terms (origination date is opened_on). */
    originalPrincipalCents: money('original_principal_cents'),
    minPaymentCents: money('min_payment_cents'),
    termMonths: integer('term_months'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index('accounts_user_idx').on(t.userId),
    check('accounts_statement_day', sql`${t.statementDay} is null or ${t.statementDay} between 1 and 31`),
    check('accounts_due_day', sql`${t.dueDay} is null or ${t.dueDay} between 1 and 31`),
    check('accounts_rate_range', sql`${t.ratePpm} is null or (${t.ratePpm} >= 0 and ${t.ratePpm} <= 1000000)`),
  ],
);

export const balanceSnapshots = pgTable(
  'balance_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    asOf: date('as_of', { mode: 'string' }).notNull(),
    balanceCents: money('balance_cents').notNull(),
    source: snapshotSource('source').notNull().default('manual'),
    /** Investment/retirement: money put in to date as of this entry (yours, and your employer's). */
    contributedCents: money('contributed_cents'),
    employerContributedCents: money('employer_contributed_cents'),
    note: text('note'),
    createdAt: created(),
  },
  (t) => [index('snapshots_account_date_idx').on(t.accountId, t.asOf), index('snapshots_user_idx').on(t.userId)],
);

/** Credit limit history: every change you record (or make with Edit). accounts.credit_limit_cents mirrors the latest. */
export const creditLimits = pgTable(
  'credit_limits',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    limitCents: money('limit_cents').notNull(),
    effectiveOn: date('effective_on', { mode: 'string' }).notNull(),
    note: text('note'),
    createdAt: created(),
  },
  (t) => [index('credit_limits_account_idx').on(t.accountId, t.effectiveOn), index('credit_limits_user_idx').on(t.userId)],
);

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull().references(() => accounts.id, { onDelete: 'cascade' }),
    occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
    kind: transactionKind('kind').notNull(),
    amountCents: money('amount_cents').notNull(),
    note: text('note'),
    createdAt: created(),
  },
  (t) => [index('transactions_account_date_idx').on(t.accountId, t.occurredOn), index('transactions_user_idx').on(t.userId)],
);

// ---- Phase 2 ----

export const budgetGroup = pgEnum('budget_group', BUDGET_GROUPS);

/** Saved simulator inputs. Results are always recomputed from these, never stored. */
export const scenarios = pgTable(
  'scenarios',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    inputs: jsonb('inputs').notNull(),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [index('scenarios_user_idx').on(t.userId)],
);

export const incomeSources = pgTable(
  'income_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Take-home (net) amount per paycheck. */
    amountCents: money('amount_cents').notNull(),
    frequency: frequency('frequency').notNull(),
    nextPayOn: date('next_pay_on', { mode: 'string' }),
    notes: text('notes'),
    /** Account the pay lands in. */
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    /** Amount changes each payday; amountCents is the minimum. */
    varies: boolean('varies').notNull().default(false),
    /** Paydays up to and including this date have been recorded (or asked about). */
    postedThrough: date('posted_through', { mode: 'string' }),
    createdAt: created(),
  },
  (t) => [index('income_user_idx').on(t.userId)],
);

export const budgetCategories = pgTable(
  'budget_categories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    group: budgetGroup('group').notNull(),
    /** Planned monthly amount. Null = use the total of this category's recurring bills. */
    monthlyBudgetCents: money('monthly_budget_cents'),
    icon: text('icon'),
    isDefault: boolean('is_default').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: created(),
  },
  (t) => [index('categories_user_idx').on(t.userId)],
);

export const recurringItems = pgTable(
  'recurring_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').notNull().references(() => budgetCategories.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    amountCents: money('amount_cents').notNull(),
    frequency: frequency('frequency').notNull(),
    nextDueOn: date('next_due_on', { mode: 'string' }),
    autopay: boolean('autopay').notNull().default(false),
    notes: text('notes'),
    /** Account the bill is paid from (or the card it's charged to). */
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    /** For loan and card payments: the account the payment lowers. */
    payToAccountId: uuid('pay_to_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    /** Several loans paid by one bill (split across them). Ids of deleted accounts are ignored. */
    payToAccountIds: jsonb('pay_to_account_ids').$type<string[]>(),
    /** Due dates up to and including this one have been recorded. */
    postedThrough: date('posted_through', { mode: 'string' }),
    createdAt: created(),
  },
  (t) => [index('recurring_user_idx').on(t.userId)],
);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    categoryId: uuid('category_id').references(() => budgetCategories.id, { onDelete: 'set null' }),
    occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
    amountCents: money('amount_cents').notNull(),
    note: text('note'),
    merchant: text('merchant'),
    /** Account it was paid with; its balance moves by this amount. */
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    /** auto (estimated) | cleared (confirmed on clearedOn) | pending (confirmed not yet). */
    clearMode: text('clear_mode').notNull().default('auto'),
    clearedOn: date('cleared_on', { mode: 'string' }),
    clearedAt: timestamp('cleared_at', { withTimezone: true, mode: 'string' }),
    createdAt: created(),
  },
  (t) => [index('expenses_user_date_idx').on(t.userId, t.occurredOn), index('expenses_account_idx').on(t.accountId)],
);

/**
 * Money moving into, out of, or between accounts: transfers, card and loan payments, paychecks,
 * and bills recorded on their due date. Everyday purchases live in `expenses` (with an account).
 */
export const ledgerKind = pgEnum('ledger_kind', LEDGER_KINDS);
export const ledger = pgTable(
  'ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    kind: ledgerKind('kind').notNull(),
    occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
    amountCents: money('amount_cents').notNull(),
    /** Money leaves this account (null = from outside, e.g. an employer). If an account is deleted,
     *  its side becomes null so the other account's history (and balance) stays as it was. */
    fromAccountId: uuid('from_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    /** Money arrives in this account (null = to outside, e.g. a biller). */
    toAccountId: uuid('to_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    categoryId: uuid('category_id').references(() => budgetCategories.id, { onDelete: 'set null' }),
    recurringId: uuid('recurring_id').references(() => recurringItems.id, { onDelete: 'set null' }),
    incomeId: uuid('income_id').references(() => incomeSources.id, { onDelete: 'set null' }),
    /** The scheduled payday or due date this entry covers. */
    payDate: date('pay_date', { mode: 'string' }),
    description: text('description'),
    note: text('note'),
    source: text('source').notNull().default('manual'),
    /** Clearing at the bank, tracked separately for each side (they can clear on different days). */
    fromClearMode: text('from_clear_mode').notNull().default('auto'),
    fromClearedOn: date('from_cleared_on', { mode: 'string' }),
    fromClearedAt: timestamp('from_cleared_at', { withTimezone: true, mode: 'string' }),
    toClearMode: text('to_clear_mode').notNull().default('auto'),
    toClearedOn: date('to_cleared_on', { mode: 'string' }),
    toClearedAt: timestamp('to_cleared_at', { withTimezone: true, mode: 'string' }),
    createdAt: created(),
  },
  (t) => [
    index('ledger_user_date_idx').on(t.userId, t.occurredOn),
    index('ledger_from_idx').on(t.fromAccountId),
    index('ledger_to_idx').on(t.toAccountId),
    // A bill posts once per due date, and once per loan when it's split across several.
    uniqueIndex('ledger_bill_once').on(t.recurringId, t.payDate, sql`coalesce(${t.toAccountId}, '00000000-0000-0000-0000-000000000000'::uuid)`),
    check('ledger_amount_positive', sql`${t.amountCents} > 0`),
  ],
);

// ---- Phase 5 ----

/** One-tap expenses you log often (e.g. "Coffee · $5 · Restaurants"). */
export const expenseTemplates = pgTable(
  'expense_templates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    categoryId: uuid('category_id').references(() => budgetCategories.id, { onDelete: 'set null' }),
    amountCents: money('amount_cents').notNull(),
    createdAt: created(),
  },
  (t) => [index('templates_user_idx').on(t.userId)],
);

/** Completed monthly reviews, with the net worth at that moment for "since last review" comparisons. */
export const reviews = pgTable(
  'reviews',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** YYYY-MM the review covers. */
    month: text('month').notNull(),
    netWorthCents: money('net_worth_cents').notNull(),
    notes: text('notes'),
    createdAt: created(),
  },
  (t) => [index('reviews_user_idx').on(t.userId)],
);
