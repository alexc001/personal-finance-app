import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { FastifyInstance } from 'fastify';
import { addDays, todayISO, type AccountDTO, type AccountTypeDTO, type ActivityDTO, type CategoryDTO, type ClearableDTO, type PendingPaycheckDTO, type SnapshotDTO } from '@pfa/core';
import { buildApp } from '../src/app';
import * as schema from '../src/db/schema';
import { postDue } from '../src/services/ledger';
import { ensureLocalUser } from '../src/services/users';

let app: FastifyInstance;
let pg: PGlite;
let db: ReturnType<typeof drizzle<typeof schema>>;
let userId = '';

async function call<T = unknown>(method: string, url: string, body?: unknown) {
  const res = await app.inject({ method: method as 'GET', url: `/api${url}`, headers: { host: 'localhost' }, ...(method === 'GET' ? {} : { payload: (body ?? {}) as object }) });
  return { status: res.statusCode, body: (res.body ? JSON.parse(res.body) : null) as T };
}
const bal = async (id: string) => (await call<AccountDTO[]>('GET', '/accounts')).body.find((a) => a.id === id)!.balanceCents;

before(async () => {
  pg = new PGlite();
  db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
  app = await buildApp(db as never, { serveWeb: false, logger: false });
  userId = await ensureLocalUser(db as never);
});
after(async () => { await app.close(); await pg.close(); });

describe('money moving between accounts', () => {
  const ids: Record<string, string> = {};
  const today = todayISO();

  it('sets up checking, savings and a card', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const t = (k: string) => types.find((x) => x.key === k)!.id;
    for (const [k, type, cents] of [['checking', 'checking', 300_000], ['savings', 'savings', 500_000], ['card', 'credit_card', 120_000]] as const) {
      const r = await call<{ id: string }>('POST', '/accounts', { typeId: t(type), name: k, initialBalanceCents: cents, initialBalanceAsOf: addDays(today, -10), creditLimitCents: type === 'credit_card' ? 500_000 : undefined });
      assert.equal(r.status, 201);
      ids[k] = r.body.id;
    }
  });

  it('a purchase on the card raises what you owe; on checking it lowers the balance', async () => {
    const cats = (await call<CategoryDTO[]>('GET', '/categories')).body;
    const groceries = cats.find((c) => c.name === 'Groceries')!.id;
    assert.equal((await call('POST', '/expenses', { categoryId: groceries, occurredOn: addDays(today, -2), amountCents: 8_500, merchant: 'Trader Joe’s', accountId: ids.card })).status, 201);
    assert.equal((await call('POST', '/expenses', { categoryId: groceries, occurredOn: addDays(today, -1), amountCents: 2_000, accountId: ids.checking })).status, 201);
    assert.equal(await bal(ids.card!), 128_500);
    assert.equal(await bal(ids.checking!), 298_000);
  });

  it('paying the card early moves money from checking and lowers the card', async () => {
    const r = await call<{ kind: string }>('POST', '/transfers', { fromAccountId: ids.checking, toAccountId: ids.card, amountCents: 100_000, occurredOn: today });
    assert.equal(r.status, 201);
    assert.equal(r.body.kind, 'card_payment');
    assert.equal(await bal(ids.card!), 28_500);
    assert.equal(await bal(ids.checking!), 198_000);
    assert.equal((await call('POST', '/transfers', { fromAccountId: ids.checking, toAccountId: ids.checking, amountCents: 1, occurredOn: today })).status, 400);
  });

  it('a transfer to savings moves money between them', async () => {
    await call('POST', '/transfers', { fromAccountId: ids.checking, toAccountId: ids.savings, amountCents: 50_000, occurredOn: today });
    assert.equal(await bal(ids.checking!), 148_000);
    assert.equal(await bal(ids.savings!), 550_000);
  });

  it('a bank balance keeps in-flight items on top, and reconciling settles them', async () => {
    // The bank shows $1,500 today, but today's card payment, transfer and yesterday's purchase haven't cleared yet.
    await call('POST', `/accounts/${ids.checking}/snapshots`, { asOf: today, balanceCents: 150_000 });
    const a = (await call<AccountDTO[]>('GET', '/accounts')).body.find((x) => x.id === ids.checking)!;
    assert.equal(a.pendingCents, -152_000);
    assert.equal(a.balanceCents, 150_000 - 152_000, 'what you really have = bank − in flight');
    // The bank actually already took all three: tick them and enter the same bank number.
    const items = (await call<ClearableDTO[]>('GET', `/accounts/${ids.checking}/clearables`)).body;
    assert.equal(items.length, 3);
    assert.equal((await call('POST', `/accounts/${ids.checking}/reconcile`, { asOf: today, balanceCents: 150_000, items: items.map((i) => ({ ...i, cleared: true })) })).status, 204);
    assert.equal(await bal(ids.checking!), 150_000);
    // History shows calculated days between the balances you entered.
    const snaps = (await call<SnapshotDTO[]>('GET', '/snapshots')).body.filter((s) => s.accountId === ids.card);
    assert.ok(snaps.some((s) => s.derived && s.balanceCents === 128_500));
  });

  it('Dec 3 payment, Dec 5 bank update: the unpaid-yet payment still counts until it clears', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const t = (k: string) => types.find((x) => x.key === k)!.id;
    const chk = (await call<{ id: string }>('POST', '/accounts', { typeId: t('checking'), name: 'Dec checking', initialBalanceCents: 480_000, initialBalanceAsOf: addDays(today, -3) })).body.id;
    const card = (await call<{ id: string }>('POST', '/accounts', { typeId: t('credit_card'), name: 'Dec card', initialBalanceCents: 90_000, initialBalanceAsOf: addDays(today, -3) })).body.id;
    await call('POST', '/transfers', { fromAccountId: chk, toAccountId: card, amountCents: 50_000, occurredOn: addDays(today, -2) });
    // Two days later the bank still shows $4,800; the payment is still pending.
    const items = (await call<ClearableDTO[]>('GET', `/accounts/${chk}/clearables`)).body;
    await call('POST', `/accounts/${chk}/reconcile`, { asOf: today, balanceCents: 480_000, items: items.map((i) => ({ ...i, cleared: false })) });
    const a = (await call<AccountDTO[]>('GET', '/accounts')).body.find((x) => x.id === chk)!;
    assert.equal(a.balanceCents, 430_000, 'still $4,300 available');
    assert.equal(a.pendingCents, -50_000);
    // It clears: mark it, and the bank's next number lines up.
    await call('POST', '/clear', { source: items[0]!.source, id: items[0]!.id, side: items[0]!.side, mode: 'cleared' });
    const b = (await call<AccountDTO[]>('GET', '/accounts')).body.find((x) => x.id === chk)!;
    assert.equal(b.balanceCents, 430_000);
    assert.equal(b.pendingCents, 0);
    // The activity list shows the card side as settled or pending on its own.
    const act = (await call<ActivityDTO[]>('GET', `/activity?accountId=${chk}`)).body;
    assert.equal(act[0]!.pending, false);
  });

  it('records a linked bill on its due date, once', async () => {
    const cats = (await call<CategoryDTO[]>('GET', '/categories')).body;
    const sub = cats.find((c) => c.name === 'Subscriptions')!.id;
    const bill = await call<{ id: string; postedThrough: string }>('POST', '/recurring', { name: 'Spotify', categoryId: sub, amountCents: 1_200, frequency: 'monthly', nextDueOn: addDays(today, 3), accountId: ids.card });
    assert.equal(bill.body.postedThrough, today, 'starts tracking from today, no back-fill');
    await postDue(db as never, userId, addDays(today, 2));
    assert.equal(await bal(ids.card!), 28_500, 'not due yet');
    await postDue(db as never, userId, addDays(today, 3));
    await postDue(db as never, userId, addDays(today, 3));
    assert.equal(await bal(ids.card!), 29_700, 'charged once');
    const act = (await call<ActivityDTO[]>('GET', `/activity?accountId=${ids.card}`)).body;
    assert.equal(act.filter((a) => a.kind === 'bill').length, 1);
  });

  it('a loan payment bill lowers checking and the loan together', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const loan = await call<{ id: string }>('POST', '/accounts', { typeId: types.find((t) => t.key === 'student_loan_private')!.id, name: 'SoFi', initialBalanceCents: 2_000_000, initialBalanceAsOf: addDays(today, -10) });
    const cats = (await call<CategoryDTO[]>('GET', '/categories')).body;
    const debt = cats.find((c) => c.group === 'debt')!.id;
    await call('POST', '/recurring', { name: 'SoFi payment', categoryId: debt, amountCents: 106_000, frequency: 'monthly', nextDueOn: addDays(today, 4), accountId: ids.checking, payToAccountId: loan.body.id });
    const before = await bal(ids.checking!);
    await postDue(db as never, userId, addDays(today, 4));
    assert.equal(await bal(ids.checking!), before - 106_000);
    assert.equal(await bal(loan.body.id), 2_000_000 - 106_000);
  });

  it('asks for a variable paycheck on payday, and records the real amount', async () => {
    const start = await bal(ids.checking!);
    const inc = await call<{ id: string }>('POST', '/income', { name: 'Work paycheck', amountCents: 210_000, frequency: 'biweekly', nextPayOn: addDays(today, 1), accountId: ids.checking, varies: true });
    await postDue(db as never, userId, addDays(today, 1));
    assert.equal(await bal(ids.checking!), start, 'variable pay is never guessed');
    const pending = async () => (await call<PendingPaycheckDTO[]>('GET', '/paychecks/pending')).body;
    // The pending list is "up to today", so look ahead by posting nothing and querying the service date directly.
    const { pendingPaychecks } = await import('../src/services/ledger');
    const p = await pendingPaychecks(db as never, userId, addDays(today, 1));
    assert.equal(p.length, 1);
    assert.equal(p[0]!.minimumCents, 210_000);
    const r = await call('POST', '/receipts', { incomeId: inc.body.id, amountCents: 243_517, occurredOn: addDays(today, 1), payDate: p[0]!.payDate });
    assert.equal(r.status, 201);
    assert.equal(await bal(ids.checking!), start + 243_517);
    assert.equal((await pendingPaychecks(db as never, userId, addDays(today, 1))).length, 0);
    assert.equal((await pending()).length, 0);
  });

  it('deleting a transfer puts both balances back', async () => {
    const act = (await call<ActivityDTO[]>('GET', `/activity?accountId=${ids.savings}`)).body;
    const t = act.find((a) => a.kind === 'transfer')!;
    assert.equal((await call('DELETE', `/ledger/${t.id}`)).status, 204);
    assert.equal(await bal(ids.savings!), 500_000);
  });
});

describe('credit limit history', () => {
  it('records the opening limit, an Edit change, and a back-dated one', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const cc = types.find((x) => x.key === 'credit_card')!.id;
    const made = await call<{ id: string }>('POST', '/accounts', { name: 'Rewards card', typeId: cc, creditLimitCents: 100_000, openedOn: '2025-03-01', initialBalanceCents: 30_000, initialBalanceAsOf: '2026-11-01' });
    const id = made.body.id;
    type D = AccountDTO & { limits: { id: string; limitCents: number; effectiveOn: string }[] };
    let d = (await call<D>('GET', `/accounts/${id}`)).body;
    assert.deepEqual(d.limits.map((l) => [l.limitCents, l.effectiveOn]), [[100_000, '2025-03-01']]);

    await call('PATCH', `/accounts/${id}`, { creditLimitCents: 175_000 });
    d = (await call<D>('GET', `/accounts/${id}`)).body;
    assert.deepEqual(d.limits.map((l) => [l.limitCents, l.effectiveOn]), [[100_000, '2025-03-01'], [175_000, todayISO()]]);
    assert.equal(d.creditLimitCents, 175_000);

    // A back-dated change sits in the middle and doesn't override today's limit.
    assert.equal((await call('POST', `/accounts/${id}/limits`, { limitCents: 50_000, effectiveOn: '2024-01-01' })).status, 204);
    d = (await call<D>('GET', `/accounts/${id}`)).body;
    assert.equal(d.limits.length, 3);
    assert.equal(d.creditLimitCents, 175_000);

    // Deleting the newest falls back to the one before.
    await call('DELETE', `/limits/${d.limits.at(-1)!.id}`);
    d = (await call<D>('GET', `/accounts/${id}`)).body;
    assert.equal(d.creditLimitCents, 100_000);
    assert.equal((await call('POST', `/accounts/${id}/limits`, { limitCents: 1, effectiveOn: addDays(todayISO(), 3) })).status, 400);
  });
});

describe('401k contributions and refunds', () => {
  it('logs you + an exact employer match in one step and remembers the match', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const k = types.find((x) => x.category === 'retirement')!.id;
    const id = (await call<{ id: string }>('POST', '/accounts', { name: 'GD 401k', typeId: k, initialBalanceCents: 1_000_000, initialBalanceAsOf: '2026-11-01', initialContributedCents: 800_000, initialEmployerContributedCents: 100_000 })).body.id;
    const r = await call('POST', `/accounts/${id}/contributions`, { occurredOn: '2026-11-20', youCents: 10_894, employerCents: 10_894, employerMatch: 'match' });
    assert.equal(r.status, 204);
    const a = (await call<AccountDTO & { employerMatch: string }>('GET', `/accounts/${id}`)).body;
    assert.equal(a.balanceCents, 1_021_788);
    assert.equal(a.contributedCents, 810_894);
    assert.equal(a.employerContributedCents, 110_894);
    assert.equal(a.employerMatch, 'match');
    // Before the last balance update it's already counted.
    assert.equal((await call('POST', `/accounts/${id}/contributions`, { occurredOn: '2026-10-01', youCents: 100 })).status, 400);
  });

  it('a refund onto a card lowers what you owe', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const cc = types.find((x) => x.key === 'credit_card')!.id;
    const id = (await call<{ id: string }>('POST', '/accounts', { name: 'Refund card', typeId: cc, initialBalanceCents: 50_000, initialBalanceAsOf: '2026-11-01' })).body.id;
    const r = await call<{ kind: string }>('POST', '/receipts', { accountId: id, amountCents: 2_000, occurredOn: '2026-11-15', description: 'Amazon return', refund: true });
    assert.equal(r.body.kind, 'refund');
    assert.equal(await bal(id), 48_000);
  });
});

describe('one bill paying several loans', () => {
  it('splits the payment across the loans and lowers each balance', async () => {
    const types = (await call<AccountTypeDTO[]>('GET', '/account-types')).body;
    const t = (k: string) => types.find((x) => x.key === k)!.id;
    const chk = (await call<{ id: string }>('POST', '/accounts', { name: 'Split checking', typeId: t('checking'), initialBalanceCents: 500_000, initialBalanceAsOf: '2026-11-01' })).body.id;
    const a = (await call<{ id: string }>('POST', '/accounts', { name: 'Ed 1', typeId: t('student_loan_federal'), ratePpm: 45_000, initialBalanceCents: 500_000, initialBalanceAsOf: '2026-11-01' })).body.id;
    const b = (await call<{ id: string }>('POST', '/accounts', { name: 'Ed 2', typeId: t('student_loan_federal'), ratePpm: 17_500, initialBalanceCents: 200_000, initialBalanceAsOf: '2026-11-01' })).body.id;
    const cat = (await call<CategoryDTO[]>('GET', '/categories')).body[0]!.id;
    const bill = (await call<{ id: string }>('POST', '/recurring', { name: 'Edfinancial', categoryId: cat, amountCents: 28_500, frequency: 'monthly', nextDueOn: '2026-11-14', accountId: chk, payToAccountIds: [a, b] })).body;
    await db.update(schema.recurringItems).set({ postedThrough: '2026-11-10' }).where(eq(schema.recurringItems.id, bill.id));
    await postDue(db as never, userId, '2026-11-20');
    await postDue(db as never, userId, '2026-11-20'); // posting twice changes nothing
    const ea = await bal(a), eb = await bal(b);
    assert.equal(500_000 - ea + (200_000 - eb), 28_500);
    assert.ok(500_000 - ea > 200_000 - eb, 'the bigger, higher-rate loan gets more');
    assert.equal(await bal(chk), 500_000 - 28_500);
  });
});
