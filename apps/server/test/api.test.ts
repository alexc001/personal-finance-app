import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import type { AccountDetailDTO, AccountDTO, AccountTypeDTO } from '@pfa/core';
import { openDatabase } from '../src/db/client';
import { buildApp } from '../src/app';

let app: FastifyInstance;
let close: () => Promise<unknown>;
const call = async <T = unknown>(method: string, url: string, payload?: unknown) => {
  const write = method !== 'GET' && method !== 'DELETE';
  const res = await app.inject({ method: method as 'GET', url: `/api${url}`, ...(write ? { payload: (payload ?? {}) as object } : {}) });
  return { status: res.statusCode, body: (res.body ? JSON.parse(res.body) : null) as T };
};

before(async () => {
  const opened = await openDatabase({ memory: true });
  close = opened.close;
  const os = await import('node:os');
  const fs = await import('node:fs');
  const path = await import('node:path');
  app = await buildApp(opened.db, { serveWeb: false, backupDir: fs.mkdtempSync(path.join(os.tmpdir(), 'pfa-bk-')) });
});
after(async () => {
  await app.close();
  await close();
});

describe('accounts API', () => {
  let types: AccountTypeDTO[];
  let hysa: AccountDetailDTO;

  it('seeds built-in account types for the local user', async () => {
    const r = await call<AccountTypeDTO[]>('GET', '/account-types');
    assert.equal(r.status, 200);
    types = r.body;
    assert.ok(types.find((t) => t.key === 'roth_ira'));
    assert.equal(types.find((t) => t.key === 'student_loan_federal')?.dayCount, 365.25);
  });

  it('creates an account with an opening balance in history', async () => {
    const typeId = types.find((t) => t.key === 'hysa')!.id;
    const r = await call<AccountDetailDTO>('POST', '/accounts', {
      typeId, name: 'Emergency fund', ratePpm: 40000, initialBalanceCents: 1_000_000, initialBalanceAsOf: '2026-10-01',
    });
    assert.equal(r.status, 201);
    hysa = r.body;
    assert.equal(hysa.balanceCents, 1_000_000);
    assert.equal(hysa.snapshots.length, 1);
    assert.equal(hysa.snapshots[0]!.source, 'opening');
  });

  it('rejects invalid input with field messages', async () => {
    const r = await call<{ issues: { path: string }[] }>('POST', '/accounts', { typeId: types[0]!.id, name: '' });
    assert.equal(r.status, 400);
    assert.ok(r.body.issues.some((i) => i.path === 'name'));
  });

  it('keeps history when the balance is updated, and the newest entry wins', async () => {
    await call('POST', `/accounts/${hysa.id}/snapshots`, { asOf: '2026-11-01', balanceCents: 1_050_000 });
    const back = await call<AccountDetailDTO>('POST', `/accounts/${hysa.id}/snapshots`, { asOf: '2026-10-15', balanceCents: 1_020_000 });
    assert.equal(back.body.snapshots.length, 3);
    assert.equal(back.body.balanceCents, 1_050_000, 'a back-dated entry does not replace the current balance');
    assert.equal(back.body.balanceAsOf, '2026-11-01');
  });

  it('updates many balances at once', async () => {
    const loanType = types.find((t) => t.key === 'student_loan_private')!.id;
    const loan = (await call<AccountDetailDTO>('POST', '/accounts', { typeId: loanType, name: 'Private loan', ratePpm: 72500, initialBalanceCents: 2_500_000, initialBalanceAsOf: '2026-11-01' })).body;
    const r = await call<{ updated: number }>('POST', '/snapshots/bulk', {
      asOf: '2026-11-29', items: [{ accountId: hysa.id, balanceCents: 1_060_000 }, { accountId: loan.id, balanceCents: 2_480_000 }],
    });
    assert.equal(r.body.updated, 2);
    const list = (await call<AccountDTO[]>('GET', '/accounts')).body;
    assert.equal(list.find((a) => a.id === loan.id)?.balanceCents, 2_480_000);
  });

  it('applies a debt payment by lowering the balance', async () => {
    const list = (await call<AccountDTO[]>('GET', '/accounts')).body;
    const loan = list.find((a) => a.name === 'Private loan')!;
    const r = await call<AccountDetailDTO>('POST', `/accounts/${loan.id}/transactions`, {
      occurredOn: '2026-11-30', kind: 'payment', amountCents: 40_000, applyToBalance: true,
    });
    assert.equal(r.body.balanceCents, 2_440_000);
    assert.equal(r.body.transactions.length, 1);
  });

  it('refuses a withdrawal larger than the balance', async () => {
    const r = await call('POST', `/accounts/${hysa.id}/transactions`, {
      occurredOn: '2026-11-30', kind: 'withdrawal', amountCents: 99_000_000, applyToBalance: true,
    });
    assert.equal(r.status, 400);
    const detail = (await call<AccountDetailDTO>('GET', `/accounts/${hysa.id}`)).body;
    assert.equal(detail.transactions.length, 0, 'the failed transaction was rolled back');
  });

  it('duplicates and deletes accounts', async () => {
    const dup = await call<AccountDetailDTO>('POST', `/accounts/${hysa.id}/duplicate`);
    assert.equal(dup.status, 201);
    assert.equal(dup.body.name, 'Emergency fund (copy)');
    assert.equal(dup.body.balanceCents, 1_060_000);
    assert.equal((await call('DELETE', `/accounts/${dup.body.id}`)).status, 204);
    assert.equal((await call('GET', `/accounts/${dup.body.id}`)).status, 404);
  });

  it('supports custom account types and protects ones in use', async () => {
    const t = await call<AccountTypeDTO>('POST', '/account-types', { label: 'Crypto', category: 'investment', rateKind: 'expected_return' });
    assert.equal(t.status, 201);
    const a = await call<AccountDetailDTO>('POST', '/accounts', { typeId: t.body.id, name: 'Coinbase' });
    assert.equal((await call('DELETE', `/account-types/${t.body.id}`)).status, 409);
    await call('DELETE', `/accounts/${a.body.id}`);
    assert.equal((await call('DELETE', `/account-types/${t.body.id}`)).status, 204);
    const builtin = types.find((x) => x.key === 'checking')!;
    assert.equal((await call('DELETE', `/account-types/${builtin.id}`)).status, 400);
  });

  it('does not expose another user\'s data', async () => {
    assert.equal((await call('GET', '/accounts/00000000-0000-4000-8000-000000000000')).status, 404);
    assert.equal((await call('GET', '/accounts/not-a-uuid')).status, 400);
  });
});

describe('contributions and credit cards', () => {
  let types: AccountTypeDTO[];
  before(async () => { types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body; });

  it('tracks money put in through balance updates and contributions', async () => {
    const typeId = types.find((t) => t.key === '401k')!.id;
    const a = (await call<AccountDetailDTO>('POST', '/accounts', {
      typeId, name: 'GD 401(k)', initialBalanceCents: 3_410_000, initialContributedCents: 2_400_000, initialEmployerContributedCents: 600_000, initialBalanceAsOf: '2026-11-01',
    })).body;
    assert.equal(a.contributedCents, 2_400_000);
    // A plain balance update carries the figures forward.
    const b = (await call<AccountDetailDTO>('POST', `/accounts/${a.id}/snapshots`, { asOf: '2026-12-01', balanceCents: 3_500_000 })).body;
    assert.equal(b.contributedCents, 2_400_000);
    assert.equal(b.employerContributedCents, 600_000);
    // A logged employer contribution raises the employer total and the balance.
    const c = (await call<AccountDetailDTO>('POST', `/accounts/${a.id}/transactions`, {
      occurredOn: '2026-12-02', kind: 'employer_contribution', amountCents: 15_000, applyToBalance: true,
    })).body;
    assert.equal(c.employerContributedCents, 615_000);
    assert.equal(c.balanceCents, 3_515_000);
    // Quick update keeps them too.
    await call('POST', '/snapshots/bulk', { asOf: '2026-12-03', items: [{ accountId: a.id, balanceCents: 3_600_000 }] });
    const d = (await call<AccountDetailDTO>('GET', `/accounts/${a.id}`)).body;
    assert.equal(d.contributedCents, 2_400_000);
    assert.equal(d.employerContributedCents, 615_000);
  });

  it('stores credit card limit and statement/due days', async () => {
    const typeId = types.find((t) => t.key === 'credit_card')!.id;
    const r = await call<AccountDetailDTO>('POST', '/accounts', {
      typeId, name: 'Chase Freedom', initialBalanceCents: 120_000, creditLimitCents: 500_000, statementDay: 5, dueDay: 30, ratePpm: 249900,
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.creditLimitCents, 500_000);
    assert.equal(r.body.statementDay, 5);
    const bad = await call('PATCH', `/accounts/${r.body.id}`, { statementDay: 40 });
    assert.equal(bad.status, 400);
  });
});

describe('promos, fees and payoff targets', () => {
  it('stores a 0% promo, marks fees reviewed only when every fee is answered', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const card = types.find((t) => t.key === 'credit_card')!.id;
    const partial = (await call<AccountDetailDTO>('POST', '/accounts', {
      typeId: card, name: 'WF Reflect', ratePpm: 249900, promoRatePpm: 0, promoEndsOn: '2027-07-20', annualFeeCents: 0, payoffTargetOn: '2027-07-01',
    })).body;
    assert.equal(partial.promoEndsOn, '2027-07-20');
    assert.equal(partial.payoffTargetOn, '2027-07-01');
    assert.equal(partial.feesReviewedOn, null, 'late fee not answered yet');
    const done = (await call<AccountDetailDTO>('PATCH', `/accounts/${partial.id}`, { annualFeeCents: 0, lateFeeCents: 4000 })).body;
    assert.ok(done.feesReviewedOn);
    assert.equal(done.lateFeeCents, 4000);
  });
});

describe('phase 2: budget, scenarios, backups', () => {
  it('seeds default categories and tracks income, bills and expenses', async () => {
    const cats = (await call<{ id: string; name: string; group: string }[]>('GET', '/categories')).body;
    assert.ok(cats.length >= 20);
    const rent = cats.find((c) => c.name === 'Rent / Mortgage')!;
    const inc = await call('POST', '/income', { name: 'Work paycheck', amountCents: 250000, frequency: 'biweekly' });
    assert.equal(inc.status, 201);
    const bill = await call<{ id: string }>('POST', '/recurring', { name: 'Rent', categoryId: rent.id, amountCents: 180000, frequency: 'monthly', nextDueOn: '2026-12-01' });
    assert.equal(bill.status, 201);
    const bad = await call('POST', '/recurring', { name: 'X', categoryId: '00000000-0000-4000-8000-000000000000', amountCents: 1, frequency: 'monthly' });
    assert.equal(bad.status, 400);
    await call('POST', '/expenses', { categoryId: cats.find((c) => c.name === 'Groceries')!.id, occurredOn: '2026-11-20', amountCents: 8450 });
    const nov = (await call<unknown[]>('GET', '/expenses?from=2026-11-01&to=2026-11-30')).body;
    assert.equal(nov.length, 1);
  });

  it('saves simulator scenarios', async () => {
    const r = await call<{ id: string; inputs: { years: number; rangePpm: number } }>('POST', '/scenarios', {
      name: 'HYSA 10 years', inputs: { initialCents: 1_000_000, annualRatePpm: 40000, rateKind: 'guaranteed', contributionCents: 50000,
        contributionFrequency: 'monthly', employerContributionCents: 0, annualIncreasePpm: 0, years: 10, oneTime: [] },
    });
    assert.equal(r.status, 201);
    assert.equal(r.body.inputs.rangePpm, 20000);
    const up = await call<{ name: string }>('PATCH', `/scenarios/${r.body.id}`, { name: 'HYSA' });
    assert.equal(up.body.name, 'HYSA');
  });

  it('exports, restores exactly, and rejects foreign files', async () => {
    const before = (await call<{ data: Record<string, unknown[]> }>('GET', '/export')).body;
    const accountsBefore = (await call<unknown[]>('GET', '/accounts')).body.length;
    // wipe by restoring an empty backup, then restore the real one
    const empty = { ...before, data: Object.fromEntries(Object.keys(before.data).map((k) => [k, []])) };
    assert.equal((await call('POST', '/import', empty)).status, 200);
    assert.equal((await call<unknown[]>('GET', '/accounts')).body.length, 0);
    assert.equal((await call('POST', '/import', before)).status, 200);
    assert.equal((await call<unknown[]>('GET', '/accounts')).body.length, accountsBefore);
    assert.equal((await call('POST', '/import', { hello: 'world' })).status, 400);
    const csvRes = await app.inject({ method: 'GET', url: '/api/export/balances.csv' });
    assert.equal(csvRes.statusCode, 200);
    assert.match(csvRes.body, /Date,Account,Balance/);
  });
});

describe('phase 3/5: loan terms, imports, templates, reviews', () => {
  it('stores loan terms', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const r = (await call<AccountDetailDTO>('POST', '/accounts', {
      typeId: types.find((t) => t.key === 'auto_loan')!.id, name: 'Civic', initialBalanceCents: 1_200_000, ratePpm: 59_000,
      originalPrincipalCents: 2_000_000, minPaymentCents: 38_000, termMonths: 60, lateFeeCents: 2500,
    })).body;
    assert.equal(r.originalPrincipalCents, 2_000_000);
    assert.equal(r.minPaymentCents, 38_000);
    assert.equal(r.termMonths, 60);
  });

  it('imports expenses, matching categories by name and creating new ones on request', async () => {
    const r = await call<{ imported: number; categoriesCreated: number }>('POST', '/import/expenses', {
      rows: [
        { occurredOn: '2026-10-02', amountCents: 4500, category: 'groceries', note: 'csv' },
        { occurredOn: '2026-10-03', amountCents: 1200, category: 'Pet supplies' },
        { occurredOn: '2026-10-04', amountCents: 999 },
      ],
      createCategories: true,
    });
    assert.equal(r.status, 200);
    assert.equal(r.body.imported, 3);
    assert.equal(r.body.categoriesCreated, 1);
    const bad = await call('POST', '/import/expenses', { rows: [{ occurredOn: '2026-13-45', amountCents: 5 }] });
    assert.equal(bad.status, 400);
  });

  it('imports balance history and rejects unknown accounts without importing anything', async () => {
    const bad = await call<{ details: { unknown: string[] } }>('POST', '/import/balances', {
      rows: [{ asOf: '2026-01-01', account: 'Civic', balanceCents: 1_900_000 }, { asOf: '2026-01-01', account: 'Nope', balanceCents: 1 }],
    });
    assert.equal(bad.status, 400);
    assert.deepEqual(bad.body.details.unknown, ['Nope']);
    const ok = await call<{ imported: number }>('POST', '/import/balances', {
      rows: [{ asOf: '2026-01-01', account: 'civic', balanceCents: 1_900_000 }, { asOf: '2026-06-01', account: 'Civic', balanceCents: 1_500_000 }],
    });
    assert.equal(ok.body.imported, 2);
    const civic = (await call<AccountDTO[]>('GET', '/accounts')).body.find((a) => a.name === 'Civic')!;
    assert.equal(civic.balanceCents, 1_200_000, 'older imported entries do not replace the current balance');
  });

  it('saves templates and reviews', async () => {
    assert.equal((await call('POST', '/templates', { name: 'Coffee', amountCents: 550 })).status, 201);
    assert.equal((await call('POST', '/reviews', { month: '2026-11', netWorthCents: 1_727_636 })).status, 201);
    assert.equal((await call('POST', '/reviews', { month: 'Nov', netWorthCents: 1 })).status, 400);
  });
});

describe('quick setup', () => {
  it('creates many accounts in one go, and saves nothing if one row is bad', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const loan = types.find((t) => t.key === 'student_loan_federal')!.id;
    const card = types.find((t) => t.key === 'credit_card')!.id;
    const before = (await call<AccountDTO[]>('GET', '/accounts')).body.length;
    const bad = await call('POST', '/accounts/bulk', { items: [{ typeId: loan, name: 'Loan 1' }, { typeId: loan, name: '' }] });
    assert.equal(bad.status, 400);
    assert.equal((await call<AccountDTO[]>('GET', '/accounts')).body.length, before);
    const ok = await call<{ created: number }>('POST', '/accounts/bulk', { items: [
      { typeId: loan, name: 'Edfinancial loan 1', institution: 'Edfinancial', ratePpm: 45000, initialBalanceCents: 350_000 },
      { typeId: loan, name: 'Edfinancial loan 2', institution: 'Edfinancial' },
      { typeId: card, name: 'Chase Freedom', creditLimitCents: 500_000, initialBalanceCents: 12_000 },
    ] });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.created, 3);
    const all = (await call<AccountDTO[]>('GET', '/accounts')).body;
    assert.equal(all.length, before + 3);
    assert.equal(all.find((a) => a.name === 'Edfinancial loan 1')?.balanceCents, 350_000);
    assert.equal(all.find((a) => a.name === 'Chase Freedom')?.creditLimitCents, 500_000);
  });
});

describe('security', () => {
  it('rejects requests addressed to an unknown host (DNS rebinding)', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/accounts', headers: { host: 'evil.example.com' } });
    assert.equal(res.statusCode, 421);
    const ok = await app.inject({ method: 'GET', url: '/api/accounts', headers: { host: '127.0.0.1:5178' } });
    assert.equal(ok.statusCode, 200);
  });
  it('does not accept form posts or other content types', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/accounts', headers: { 'content-type': 'text/plain' }, payload: 'x' });
    assert.equal(res.statusCode, 415);
    const empty = await app.inject({ method: 'POST', url: '/api/backups' });
    assert.equal(empty.statusCode, 415, 'body-less cross-site posts are refused too');
  });
  it('neutralizes spreadsheet formulas in CSV exports', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    await call('POST', '/accounts', { typeId: types.find((t) => t.key === 'checking')!.id, name: '=HYPERLINK("http://x")', monthlyFeeCents: 0, overdraftFeeCents: 0 });
    const csvRes = await app.inject({ method: 'GET', url: '/api/export/accounts.csv' });
    assert.match(csvRes.body, /'=HYPERLINK/);
  });
});
