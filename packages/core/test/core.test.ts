import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths, balanceOn, dailyInterest, historyDates, netWorthSeries, parseMoney, percentToPpm,
  summarize, toMonthly, type AccountForCalc,
} from '../src/index';

describe('money', () => {
  it('parses common inputs into cents', () => {
    assert.equal(parseMoney('$1,234.56'), 123456);
    assert.equal(parseMoney('2468,10'), 246810); // decimal comma
    assert.equal(parseMoney('45678.9'), 4567890);
    assert.equal(parseMoney('-50'), -5000);
    assert.equal(parseMoney('abc'), null);
    assert.equal(parseMoney(''), null);
  });
  it('normalizes frequencies to a monthly average', () => {
    assert.equal(toMonthly(10000, 'biweekly'), 21667);
    assert.equal(toMonthly(10000, 'weekly'), 43333);
    assert.equal(toMonthly(10000, 'annually'), 833);
    assert.equal(toMonthly(10000, 'none'), 0);
  });
  it('converts rates exactly', () => {
    assert.equal(percentToPpm(7.25), 72500);
    assert.equal(percentToPpm(4.125), 41250);
  });
});

describe('dates', () => {
  it('clamps month-end when adding months', () => {
    assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
    assert.equal(addMonths('2026-11-29', 2), '2027-01-29');
  });
});

describe('daily interest', () => {
  it('is balance x rate / day count, in cents', () => {
    // $3,650.00 at 5% over 365 days = 50 cents a day; $3,652.50 at 4% over 365.25 days = 40 cents a day.
    assert.ok(Math.abs(dailyInterest(365_000, percentToPpm(5), 365) - 50) < 1e-9);
    assert.ok(Math.abs(dailyInterest(365_250, percentToPpm(4), 365.25) - 40) < 1e-9);
    const loans = [[365_000, 5, 365], [365_250, 4, 365.25], [730_000, 2.5, 365]] as const;
    const total = loans.reduce((t, [bal, r, d]) => t + dailyInterest(bal, percentToPpm(r), d), 0);
    assert.ok(Math.abs(total - 140) < 1e-9); // 50 + 40 + 50
  });
  it('is zero for zero balance or rate', () => {
    assert.equal(dailyInterest(0, 50000, 365), 0);
    assert.equal(dailyInterest(1000, 0, 365), 0);
  });
});

describe('history', () => {
  const snaps = [
    { accountId: 'a', asOf: '2026-01-01', balanceCents: 100, createdAt: '2026-01-01T10:00:00Z' },
    { accountId: 'a', asOf: '2026-02-01', balanceCents: 200, createdAt: '2026-02-01T10:00:00Z' },
    { accountId: 'a', asOf: '2026-02-01', balanceCents: 250, createdAt: '2026-02-01T12:00:00Z' }, // same-day correction
    { accountId: 'd', asOf: '2026-01-15', balanceCents: 80, createdAt: '2026-01-15T10:00:00Z' },
  ];
  it('picks the latest snapshot on or before a date, newest entry wins a tie', () => {
    assert.equal(balanceOn(snaps.filter((s) => s.accountId === 'a'), '2025-12-31'), null);
    assert.equal(balanceOn(snaps.filter((s) => s.accountId === 'a'), '2026-01-20'), 100);
    assert.equal(balanceOn(snaps.filter((s) => s.accountId === 'a'), '2026-03-01'), 250);
  });
  it('builds a net worth series subtracting liabilities', () => {
    const accounts = [{ id: 'a', class: 'asset' as const }, { id: 'd', class: 'liability' as const }];
    const dates = historyDates(snaps, '2026-03-01');
    assert.deepEqual(dates, ['2026-01-01', '2026-01-15', '2026-02-01', '2026-03-01']);
    const series = netWorthSeries(accounts, snaps, dates);
    assert.deepEqual(series.map((p) => p.netWorthCents), [100, 20, 170, 170]);
  });
});

describe('summary', () => {
  const base: Omit<AccountForCalc, 'id' | 'class' | 'category' | 'rateKind' | 'balanceCents' | 'ratePpm'> = {
    dayCount: 365, balanceAsOf: '2026-11-01', contributionCents: 0, contributionFrequency: 'none', employerContributionCents: 0,
  };
  const accounts: AccountForCalc[] = [
    { ...base, id: 'hysa', class: 'asset', category: 'cash', rateKind: 'apy', balanceCents: 1_000_000, ratePpm: 40000 },
    { ...base, id: 'roth', class: 'asset', category: 'retirement', rateKind: 'expected_return', balanceCents: 500_000, ratePpm: 70000,
      contributionCents: 50000, contributionFrequency: 'monthly' },
    { ...base, id: '401k', class: 'asset', category: 'retirement', rateKind: 'expected_return', balanceCents: 0, ratePpm: 70000,
      contributionCents: 20000, contributionFrequency: 'biweekly', employerContributionCents: 10000 },
    { ...base, id: 'loan', class: 'liability', category: 'debt', rateKind: 'interest_charged', balanceCents: 365_000, ratePpm: 100000,
      balanceAsOf: '2026-09-01' },
  ];
  const s = summarize(accounts, '2026-11-29');
  it('totals assets, debt and net worth', () => {
    assert.equal(s.totalAssetsCents, 1_500_000);
    assert.equal(s.cashCents, 1_000_000);
    assert.equal(s.retirementCents, 500_000);
    assert.equal(s.totalDebtCents, 365_000);
    assert.equal(s.netWorthCents, 1_135_000);
  });
  it('keeps guaranteed interest separate from assumed returns', () => {
    assert.equal(s.guaranteedAnnualInterestCents, 40_000);
    assert.equal(s.expectedAnnualGrowthCents, 35_000);
  });
  it('normalizes contributions including employer match', () => {
    assert.equal(s.monthlyContributionsCents, 50000 + 43333 + 21667);
    assert.equal(s.monthlyEmployerCents, 21667);
  });
  it('computes debt interest and staleness', () => {
    assert.ok(Math.abs((s.debtDailyInterest) - (100)) < 0.5 * 10 ** -6); // $3,650 at 10% / 365 = $1.00/day
    assert.deepEqual(s.staleAccountIds, ['loan']);
  });
});

import { creditCardStatus, gainBreakdown, nextDayOfMonth } from '../src/index';

describe('investment gains', () => {
  it('separates money put in from growth', () => {
    const g = gainBreakdown(3_410_000, 2_400_000, 600_000)!;
    assert.equal(g.totalInCents, 3_000_000);
    assert.equal(g.gainCents, 410_000);
    assert.ok(Math.abs(g.gainPct! - 0.13667) < 0.0001);
  });
  it('handles losses and missing figures', () => {
    assert.equal(gainBreakdown(90_000, 100_000, null)!.gainCents, -10_000);
    assert.equal(gainBreakdown(90_000, null, null), null);
  });
});

describe('credit cards', () => {
  it('finds the next statement and due dates, clamping short months', () => {
    assert.equal(nextDayOfMonth('2026-11-29', 15), '2026-12-15');
    assert.equal(nextDayOfMonth('2026-11-10', 15), '2026-11-15');
    assert.equal(nextDayOfMonth('2027-02-01', 31), '2027-02-28');
    assert.equal(nextDayOfMonth('2026-11-29', 29), '2026-11-29');
  });
  it('computes utilization and the payment needed before the statement closes', () => {
    const c = creditCardStatus({ balanceCents: 120_000, limitCents: 500_000, statementDay: 5, dueDay: 30, today: '2026-11-29' })!;
    assert.equal(c.utilization, 0.24);
    assert.equal(c.band, 'good');
    assert.equal(c.availableCents, 380_000);
    assert.equal(c.payForUnder10Cents, 70_000);
    assert.equal(c.payForUnder30Cents, 0);
    assert.equal(c.nextStatement, '2026-12-05');
    assert.equal(c.daysToStatement, 6);
    assert.equal(c.nextDue, '2026-11-30');
  });
});

import { effectiveRatePpm, interestNext12Months, monthsUntil, requiredMonthlyPayment } from '../src/index';

describe('payoff planning', () => {
  it('matches the standard amortization formula', () => {
    // $10,000 at 6% over 36 months → $304.22/month
    const r = requiredMonthlyPayment({ balanceCents: 1_000_000, aprPpm: 60000, months: 36 });
    assert.ok(Math.abs(r.paymentCents - 30422) <= 1, String(r.paymentCents));
  });
  it('splits a 0% balance evenly', () => {
    const r = requiredMonthlyPayment({ balanceCents: 240_000, aprPpm: 0, months: 8 });
    assert.equal(r.paymentCents, 30000);
    assert.equal(r.totalInterestCents, 0);
  });
  it('accounts for a promo period followed by the regular APR', () => {
    const withPromo = requiredMonthlyPayment({ balanceCents: 500_000, aprPpm: 250000, months: 24, promoPpm: 0, promoMonths: 8 });
    const noPromo = requiredMonthlyPayment({ balanceCents: 500_000, aprPpm: 250000, months: 24 });
    assert.ok(withPromo.paymentCents < noPromo.paymentCents);
    assert.ok(withPromo.totalInterestCents < noPromo.totalInterestCents);
  });
  it('counts months to a target and uses the promo rate until it ends', () => {
    assert.equal(monthsUntil('2026-11-29', '2027-07-20'), 8);
    assert.equal(monthsUntil('2026-11-29', '2026-11-01'), 0);
    assert.equal(effectiveRatePpm(249900, 0, '2027-07-20', '2026-11-29'), 0);
    assert.equal(effectiveRatePpm(249900, 0, '2027-07-20', '2027-07-21'), 249900);
    // 8 promo months at 0%, then 4 months at 24% on $1,000 → $80
    assert.equal(interestNext12Months({ balanceCents: 100_000, aprPpm: 240000, promoPpm: 0, promoEndsOn: '2027-07-20', today: '2026-11-29' }), 8000);
  });
});

import { monthPlan, nextOccurrence, project, projectRange } from '../src/index';

describe('growth projection', () => {
  const base = {
    startDate: '2026-12-01', initialCents: 1_000_000, annualRatePpm: 40000, rateKind: 'guaranteed' as const,
    contributionCents: 50000, contributionFrequency: 'monthly' as const, employerContributionCents: 0,
    annualIncreasePpm: 0, years: 10, oneTime: [],
  };
  it('reproduces the APY exactly with no contributions', () => {
    const r = project({ ...base, contributionCents: 0, years: 1 });
    assert.equal(r.finalCents, 1_040_000);
  });
  it('$10k at 4% APY + $500/mo for 10 years', () => {
    const r = project(base);
    assert.equal(r.totalContributedCents, 1_000_000 + 50000 * 120);
    // closed form: 10000·1.04^10 + 500·((1+r)^120−1)/r with monthly r from APY = $88,150.41
    assert.ok(Math.abs(r.finalCents - 8_815_041) <= 1, String(r.finalCents));
    assert.equal(r.years.length, 10);
    assert.equal(r.finalCents, r.totalContributedCents + r.totalInterestCents);
  });
  it('applies raises, one-time deposits, withdrawals and employer money', () => {
    const r = project({ ...base, employerContributionCents: 25000, annualIncreasePpm: 30000, years: 2,
      oneTime: [{ month: 6, amountCents: 200_000 }, { month: 12, amountCents: -100_000 }] });
    assert.equal(r.totalEmployerCents, Math.round(25000 * 12 + 25000 * 1.03 * 12));
    assert.equal(r.totalWithdrawnCents, 100_000);
  });
  it('draws a range only for estimates', () => {
    assert.equal(projectRange(base, 20000).low, null);
    const est = projectRange({ ...base, rateKind: 'estimate', annualRatePpm: 70000 }, 20000);
    assert.ok(est.low!.finalCents < est.base.finalCents && est.base.finalCents < est.high!.finalCents);
  });
});

describe('budget', () => {
  it('matches the available-to-spend example ($1,250)', () => {
    const cats = [
      { id: 'rent', name: 'Rent', group: 'fixed' as const, monthlyBudgetCents: null },
      { id: 'loans', name: 'Loans', group: 'debt' as const, monthlyBudgetCents: null },
      { id: 'sav', name: 'Savings', group: 'savings' as const, monthlyBudgetCents: 50000 },
      { id: 'inv', name: 'Roth', group: 'investing' as const, monthlyBudgetCents: 75000 },
      { id: 'groc', name: 'Groceries', group: 'variable' as const, monthlyBudgetCents: 50000 },
      { id: 'fun', name: 'Fun', group: 'variable' as const, monthlyBudgetCents: null },
    ];
    const p = monthPlan({
      incomes: [{ amountCents: 500000, frequency: 'monthly' }], categories: cats,
      recurring: [{ categoryId: 'rent', amountCents: 150000, frequency: 'monthly' }, { categoryId: 'loans', amountCents: 50000, frequency: 'monthly' }],
      expenses: [
        { categoryId: 'groc', occurredOn: '2026-11-05', amountCents: 60000 }, // $100 over
        { categoryId: 'fun', occurredOn: '2026-11-10', amountCents: 20000 }, // unplanned
        { categoryId: 'groc', occurredOn: '2026-10-30', amountCents: 99999 }, // last month, ignored
      ],
      today: '2026-11-29',
    });
    assert.equal(p.discretionaryCents, 125000);
    assert.equal(p.overspendCents, 10000);
    assert.equal(p.unplannedSpentCents, 20000);
    assert.equal(p.safeToSpendCents, 95000);
    assert.equal(p.daysLeftInMonth, 2);
    assert.equal(p.weeklyAllowanceCents, 95000);
  });
  it('steps recurring dates forward', () => {
    assert.equal(nextOccurrence('2026-01-31', 'monthly', '2026-11-29'), '2026-11-30');
    assert.equal(nextOccurrence('2026-11-06', 'biweekly', '2026-11-29'), '2026-12-04');
    assert.equal(nextOccurrence('2026-11-01', 'semimonthly', '2026-11-29'), '2026-12-01');
  });
});

import { simulatePayoff } from '../src/index';

describe('payoff strategies', () => {
  const debts = [
    { id: 'card', name: 'Card', balanceCents: 300_000, aprPpm: 249_900, minPaymentCents: 9_000 },
    { id: 'private', name: 'Private loan', balanceCents: 2_500_000, aprPpm: 72_500, minPaymentCents: 50_000 },
    { id: 'fed', name: 'Fed', balanceCents: 150_000, aprPpm: 17_500, minPaymentCents: 2_500 },
  ];
  it('avalanche beats snowball on interest, both beat minimums', () => {
    const a = simulatePayoff(debts, 50_000, 'avalanche', '2026-12-01');
    const s = simulatePayoff(debts, 50_000, 'snowball', '2026-12-01');
    const m = simulatePayoff(debts, 50_000, 'minimums', '2026-12-01');
    assert.ok(!a.stalled && !s.stalled && !m.stalled);
    assert.ok(a.totalInterestCents <= s.totalInterestCents);
    assert.ok(s.totalInterestCents < m.totalInterestCents);
    assert.ok(a.months < m.months);
    assert.equal(a.order[0]!.id, 'card'); // highest rate first
    assert.equal(s.order[0]!.id, 'fed'); // smallest balance first
    // everything paid = principal + interest
    const principal = debts.reduce((t, d) => t + d.balanceCents, 0);
    assert.ok(Math.abs(a.totalPaidCents - (principal + a.totalInterestCents)) <= 5);
  });
  it('flags payments that never pay the debt off', () => {
    const r = simulatePayoff([{ id: 'x', name: 'X', balanceCents: 1_000_000, aprPpm: 240_000, minPaymentCents: 1_000 }], 0, 'minimums', '2026-12-01', 120);
    assert.equal(r.stalled, true);
    assert.equal(r.payoffDate, null);
  });
});

import { monthEnds, occurrencesBetween, projectCashFlow, seriesByCategory } from '../src/index';

describe('reports', () => {
  it('lists month ends', () => {
    assert.deepEqual(monthEnds('2026-09-15', '2026-11-29'), ['2026-09-30', '2026-10-31', '2026-11-29']);
  });
  it('counts three-paycheck months for biweekly pay', () => {
    assert.equal(occurrencesBetween('2026-01-02', 'biweekly', '2027-01-01', '2027-01-31'), 3); // Jan 1, 15, 29 2027
    assert.equal(occurrencesBetween('2026-01-02', 'biweekly', '2027-02-01', '2027-02-28'), 2);
    assert.equal(occurrencesBetween(null, 'biweekly', '2027-02-01', '2027-02-28'), null);
  });
  it('projects cash flow by actual paydays', () => {
    const r = projectCashFlow({
      incomes: [{ amountCents: 245000, frequency: 'biweekly', nextPayOn: '2026-01-02' }],
      recurring: [{ categoryId: 'rent', amountCents: 180000, frequency: 'monthly', nextDueOn: '2026-12-01' }],
      categories: [{ id: 'rent', group: 'fixed', monthlyBudgetCents: null }, { id: 'roth', group: 'investing', monthlyBudgetCents: 58300 }],
      today: '2026-12-10', months: 2,
    });
    assert.equal(r[0]!.month, '2027-01');
    assert.equal(r[0]!.paychecks, 3);
    assert.equal(r[0]!.incomeCents, 735000);
    assert.equal(r[0]!.outflowCents, 180000 + 58300);
    assert.equal(r[0]!.savingsCents, 58300);
    assert.equal(r[1]!.paychecks, 2);
  });
  it('splits balances by category and tracks invested value vs money in', () => {
    const accts = [{ id: 'r', class: 'asset' as const, category: 'retirement' as const }, { id: 'd', class: 'liability' as const, category: 'debt' as const }];
    const snaps = [
      { accountId: 'r', asOf: '2026-01-01', balanceCents: 1000, contributedCents: 900, createdAt: 'a' },
      { accountId: 'd', asOf: '2026-01-01', balanceCents: 300, createdAt: 'a' },
    ];
    const [p] = seriesByCategory(accts, snaps, ['2026-02-01']);
    assert.equal(p!.netWorth, 700);
    assert.equal(p!.investedIn, 900);
    assert.equal(p!.investedValue, 1000);
  });
});

describe('spending pace', () => {
  it('builds a running total by day and stops at today', async () => {
    const { cumulativeSpend } = await import('../src/index');
    const s = cumulativeSpend([
      { categoryId: null, occurredOn: '2026-11-02', amountCents: 1000 },
      { categoryId: null, occurredOn: '2026-11-02', amountCents: 500 },
      { categoryId: null, occurredOn: '2026-11-05', amountCents: 250 },
      { categoryId: null, occurredOn: '2026-10-31', amountCents: 9999 },
    ], '2026-11-01', '2026-11-06');
    assert.equal(s.length, 30);
    assert.deepEqual(s.slice(0, 7), [0, 1500, 1500, 1500, 1750, 1750, null]);
  });
  it('lists each bill date in a window', async () => {
    const { billsDueBetween } = await import('../src/index');
    const due = billsDueBetween([
      { categoryId: 'c', amountCents: 100, frequency: 'weekly' as const, nextDueOn: '2026-11-03' },
      { categoryId: 'c', amountCents: 900, frequency: 'monthly' as const, nextDueOn: '2026-10-01' },
    ], '2026-11-10', '2026-11-30');
    assert.deepEqual(due.map((d) => d.on), ['2026-11-10', '2026-11-17', '2026-11-24']);
  });
});

describe('statement reader', () => {
  it('reads a credit card statement', async () => {
    const { parseStatement } = await import('../src/index');
    const { CARD } = await import('./fixtures/statements');
    const f = parseStatement(CARD);
    assert.equal(f.kind, 'credit_card');
    assert.equal(f.institution?.value, 'Chase');
    assert.equal(f.last4?.value, '4417');
    assert.equal(f.balance?.value, 61248);
    assert.equal(f.minimumPayment?.value, 4000);
    assert.equal(f.dueDate?.value, '2026-12-11');
    assert.equal(f.statementDate?.value, '2026-11-14');
    assert.equal(f.creditLimit?.value, 850000);
    assert.equal(f.rate?.value, 204900);
    assert.equal(f.fees.late, null, 'the "up to $40" warning is not a fee that was charged');
    const out = f.transactions.filter((t) => t.direction === 'out');
    assert.equal(out.length, 6);
    assert.deepEqual(out[0], { date: '2026-10-16', description: 'WHOLE FOODS MARKET #10234 SPRINGFIELD IL', amountCents: 8612, direction: 'out', line: out[0]!.line });
    assert.equal(f.transactions.find((t) => t.direction === 'in')?.amountCents, 120433);
  });

  it('reads a student loan statement', async () => {
    const { parseStatement } = await import('../src/index');
    const { LOAN } = await import('./fixtures/statements');
    const f = parseStatement(LOAN);
    assert.equal(f.kind, 'loan');
    assert.equal(f.institution?.value, 'Edfinancial');
    assert.equal(f.balance?.value, 2414965);
    assert.equal(f.minimumPayment?.value, 21437);
    assert.equal(f.dueDate?.value, '2026-12-01');
    assert.equal(f.statementDate?.value, '2026-11-03');
    assert.equal(f.rate?.value, 45300);
  });

  it('reads a checking statement with deposit and withdrawal sections', async () => {
    const { parseStatement } = await import('../src/index');
    const { BANK } = await import('./fixtures/statements');
    const f = parseStatement(BANK);
    assert.equal(f.kind, 'bank');
    assert.equal(f.institution?.value, 'Bank of America');
    assert.equal(f.balance?.value, 574935);
    assert.equal(f.statementDate?.value, '2026-11-13');
    assert.equal(f.minimumPayment, null);
    assert.equal(f.fees.monthly, null, 'a waived fee is not a charge');
    const ins = f.transactions.filter((t) => t.direction === 'in');
    const outs = f.transactions.filter((t) => t.direction === 'out');
    assert.equal(ins.length, 2);
    assert.equal(outs.length, 4);
    assert.equal(outs[2]!.amountCents, 195000);
  });

  it('reads an investment statement', async () => {
    const { parseStatement } = await import('../src/index');
    const { INVEST } = await import('./fixtures/statements');
    const f = parseStatement(INVEST);
    assert.equal(f.kind, 'investment');
    assert.equal(f.institution?.value, 'Fidelity');
    assert.equal(f.balance?.value, 1840211);
    assert.equal(f.statementDate?.value, '2026-10-31');
  });

  it('flags image-only PDFs and guesses categories from merchant names', async () => {
    const { parseStatement, guessCategory } = await import('../src/index');
    assert.equal(parseStatement(['', ' ']).looksScanned, true);
    const cats = ['Groceries', 'Restaurants', 'Gas', 'Shopping', 'Subscriptions'];
    assert.equal(guessCategory('WHOLE FOODS MARKET #10234', cats), 'Groceries');
    assert.equal(guessCategory('DOORDASH*CHIPOTLE', cats), 'Restaurants');
    assert.equal(guessCategory('NETFLIX.COM', cats), 'Subscriptions');
    assert.equal(guessCategory('RANDOM LLC', cats), null);
  });
});

describe('ledger balances', () => {
  it('applies movements after the latest entered balance', async () => {
    const { currentBalance, sideDelta } = await import('../src/index');
    const anchors = [{ asOf: '2026-12-01', createdAt: '2026-12-01T10:00:00Z', balanceCents: 100_000 }];
    const moves = [
      { on: '2026-11-30', createdAt: '2026-11-30T09:00:00Z', delta: -5_000 },          // before the anchor: already in it
      { on: '2026-12-01', createdAt: '2026-12-01T09:00:00Z', delta: -1_000 },          // same day, entered before: already in it
      { on: '2026-12-01', createdAt: '2026-12-01T11:00:00Z', delta: sideDelta('asset', 'out', 2_500) },
      { on: '2026-12-03', createdAt: '2026-12-03T09:00:00Z', delta: sideDelta('asset', 'in', 210_000) },
    ];
    const r = currentBalance(anchors, moves);
    assert.deepEqual({ balanceCents: r.balanceCents, asOf: r.asOf }, { balanceCents: 307_500, asOf: '2026-12-03' });
  });
  it('a card goes up when you spend and down when you pay it', async () => {
    const { sideDelta } = await import('../src/index');
    assert.equal(sideDelta('liability', 'out', 4_000), 4_000);
    assert.equal(sideDelta('liability', 'in', 4_000), -4_000);
  });
  it('builds a daily timeline with derived points', async () => {
    const { balanceTimeline } = await import('../src/index');
    const t = balanceTimeline(
      [{ asOf: '2026-12-01', createdAt: 'a', balanceCents: 1000 }, { asOf: '2026-12-05', createdAt: 'z', balanceCents: 900 }],
      [{ on: '2026-12-02', createdAt: 'b', delta: -100 }, { on: '2026-12-02', createdAt: 'c', delta: -50 }, { on: '2026-12-06', createdAt: 'd', delta: 25 }],
    );
    assert.deepEqual(t, [
      { asOf: '2026-12-01', balanceCents: 1000, derived: false },
      { asOf: '2026-12-02', balanceCents: 850, derived: true },
      { asOf: '2026-12-05', balanceCents: 900, derived: false },
      { asOf: '2026-12-06', balanceCents: 925, derived: true },
    ]);
  });
  it('times card payments before the statement closes', async () => {
    const { cardTiming, cardPaymentPresets } = await import('../src/index');
    const t = cardTiming('2026-12-05', 14, 11);
    assert.equal(t.statementCloses, '2026-12-14');
    assert.equal(t.payBy, '2026-12-11');
    assert.equal(t.due, '2026-12-11');
    assert.equal(cardTiming('2026-12-20', 14, 11).statementCloses, '2027-01-14');
    assert.equal(cardTiming('2027-02-10', 31, null).statementCloses, '2027-02-28');
    const p = cardPaymentPresets(250_000, 850_000, 4_000);
    assert.deepEqual(p.map((x) => x.key), ['full', 'u10', 'min'], 'already under 30%, so no 30% option');
    assert.equal(p[1]!.cents, 250_000 - 85_000 + 100);
  });
});

describe('pending vs cleared', () => {
  it('keeps a payment that has not cleared when you enter the bank balance (Dec 3 → Dec 5)', async () => {
    const { currentBalance, clearDate, clearDays, sideDelta } = await import('../src/index');
    // Checking had $4,800. On Dec 3 you pay your card $500; it takes a few days to clear.
    const pay = { on: '2026-12-03', createdAt: '2026-12-03T12:00:00Z', delta: sideDelta('asset', 'out', 50_000) };
    // On Dec 5 the bank still shows $4,800, and you confirm the payment is still pending.
    const anchors = [{ asOf: '2026-12-05', createdAt: '2026-12-05T09:00:00Z', balanceCents: 480_000 }];
    const stillPending = { ...pay, clearOn: clearDate('pending', null, pay.on, 0) };
    assert.deepEqual(currentBalance(anchors, [stillPending], '2026-12-05'), { balanceCents: 430_000, asOf: '2026-12-05', pendingCents: -50_000, pendingCount: 1 });
    // Once you confirm it cleared on Dec 5, the bank balance already includes it.
    const cleared = { ...pay, clearOn: clearDate('cleared', '2026-12-05', pay.on, 0) };
    assert.equal(currentBalance([{ ...anchors[0]!, balanceCents: 430_000, createdAt: '2026-12-05T13:00:00Z' }], [cleared], '2026-12-05').balanceCents, 430_000);
    // With no confirmation the estimate is used: a card payment leaves checking in about a day.
    assert.equal(clearDays('card_payment', 'out'), 1);
    assert.equal(clearDate('auto', null, '2026-12-03', 1), '2026-12-04');
  });
  it('counts pending money in the balance but not in what the bank shows', async () => {
    const { currentBalance } = await import('../src/index');
    const r = currentBalance([{ asOf: '2026-12-01', createdAt: 'a', balanceCents: 100_000 }],
      [{ on: '2026-12-04', createdAt: 'b', delta: -2_000, clearOn: '2026-12-06' }, { on: '2026-12-02', createdAt: 'c', delta: -1_000, clearOn: '2026-12-03' }], '2026-12-05');
    assert.equal(r.balanceCents, 97_000);
    assert.equal(r.pendingCents, -2_000);
    assert.equal(r.balanceCents - r.pendingCents, 99_000, 'bank should show 99,000');
  });
});
