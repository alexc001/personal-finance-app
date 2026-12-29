import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from './db/client';
import * as A from './services/accounts';
import * as T from './services/accountTypes';
import * as B from './services/budget';
import * as K from './services/backup';
import * as I from './services/imports';
import * as U from './services/users';
import * as L from './services/ledger';
import { config } from './config';

const idParam = z.object({ id: z.string().uuid() });

export async function registerRoutes(app: FastifyInstance, opts: { db: Database; backupDir?: string }) {
  const { db } = opts;
  const backupDir = opts.backupDir ?? config.backupDir;
  const id = (p: unknown) => idParam.parse(p).id;

  app.get('/health', async () => ({ ok: true }));
  app.get('/me', (req) => U.getMe(db, req.userId));
  app.post('/me/accept-terms', (req) => U.acceptTerms(db, req.userId, req.body));
  app.put('/me/dashboard', (req) => U.saveDashboard(db, req.userId, req.body));

  app.get('/account-types', (req) => T.listAccountTypes(db, req.userId));
  app.post('/account-types', async (req, reply) => reply.status(201).send(await T.createAccountType(db, req.userId, req.body)));
  app.patch('/account-types/:id', (req) => T.updateAccountType(db, req.userId, id(req.params), req.body));
  app.delete('/account-types/:id', async (req, reply) => {
    await T.deleteAccountType(db, req.userId, id(req.params));
    return reply.status(204).send();
  });

  app.get('/accounts', (req) => A.listAccounts(db, req.userId));
  app.post('/accounts', async (req, reply) => {
    const newId = await A.createAccount(db, req.userId, req.body);
    return reply.status(201).send(await A.getAccount(db, req.userId, newId));
  });
  app.post('/accounts/bulk', async (req, reply) => {
    const ids = await A.createAccountsBulk(db, req.userId, req.body);
    return reply.status(201).send({ created: ids.length, ids });
  });
  app.post('/accounts/reorder', async (req, reply) => {
    const { ids } = z.object({ ids: z.array(z.string().uuid()).max(1000) }).parse(req.body);
    await A.reorderAccounts(db, req.userId, ids);
    return reply.status(204).send();
  });
  app.get('/accounts/:id', (req) => A.getAccount(db, req.userId, id(req.params)));
  app.patch('/accounts/:id', async (req) => {
    await A.updateAccount(db, req.userId, id(req.params), req.body);
    return A.getAccount(db, req.userId, id(req.params));
  });
  app.delete('/accounts/:id', async (req, reply) => {
    await A.deleteAccount(db, req.userId, id(req.params));
    return reply.status(204).send();
  });
  app.post('/accounts/:id/duplicate', async (req, reply) => {
    const newId = await A.duplicateAccount(db, req.userId, id(req.params));
    return reply.status(201).send(await A.getAccount(db, req.userId, newId));
  });

  app.post('/accounts/:id/snapshots', async (req, reply) => {
    await A.addSnapshot(db, req.userId, id(req.params), req.body);
    return reply.status(201).send(await A.getAccount(db, req.userId, id(req.params)));
  });
  app.get('/snapshots', (req) => A.listAllSnapshots(db, req.userId));
  app.post('/snapshots/bulk', (req) => A.bulkSnapshots(db, req.userId, req.body));
  app.delete('/snapshots/:id', async (req, reply) => {
    await A.deleteSnapshot(db, req.userId, id(req.params));
    return reply.status(204).send();
  });

  app.post('/accounts/:id/transactions', async (req, reply) => {
    await A.addTransaction(db, req.userId, id(req.params), req.body);
    return reply.status(201).send(await A.getAccount(db, req.userId, id(req.params)));
  });
  app.delete('/transactions/:id', async (req, reply) => {
    await A.deleteTransaction(db, req.userId, id(req.params));
    return reply.status(204).send();
  });

  // ---- Phase 2: income, budget, expenses, scenarios ----
  type Store = {
    list: (db: Database, userId: string) => Promise<unknown>;
    create: (db: Database, userId: string, body: unknown) => Promise<unknown>;
    update: (db: Database, userId: string, id: string, body: unknown) => Promise<unknown>;
    remove: (db: Database, userId: string, id: string) => Promise<void>;
  };
  const crud = (base: string, svc: Store) => {
    app.get(base, (req) => svc.list(db, req.userId));
    app.post(base, async (req, reply) => reply.status(201).send(await svc.create(db, req.userId, req.body)));
    app.patch(`${base}/:id`, (req) => svc.update(db, req.userId, id(req.params), req.body));
    app.delete(`${base}/:id`, async (req, reply) => {
      await svc.remove(db, req.userId, id(req.params));
      return reply.status(204).send();
    });
  };
  crud('/income', B.incomes);
  crud('/categories', B.categories);
  crud('/recurring', B.recurring);
  crud('/scenarios', B.scenarioStore);
  crud('/templates', I.templates);
  crud('/reviews', I.reviewLog);
  app.post('/import/expenses', { bodyLimit: 10_000_000 }, (req) => I.importExpenses(db, req.userId, req.body));
  app.post('/import/balances', { bodyLimit: 10_000_000 }, (req) => I.importBalances(db, req.userId, req.body));
  app.get('/expenses', (req) => {
    const q = z.object({ from: z.string().optional(), to: z.string().optional() }).parse(req.query);
    return B.expensesBetween(db, req.userId, q.from, q.to);
  });
  app.post('/expenses', async (req, reply) => reply.status(201).send(await B.expenseLog.create(db, req.userId, req.body)));
  app.patch('/expenses/:id', (req) => B.expenseLog.update(db, req.userId, id(req.params), req.body));
  app.delete('/expenses/:id', async (req, reply) => {
    await B.expenseLog.remove(db, req.userId, id(req.params));
    return reply.status(204).send();
  });

  // ---- Ledger: transfers, card payments, paychecks, activity ----
  app.get('/activity', (req) => L.listActivity(db, req.userId, req.query));
  app.post('/transfers', async (req, reply) => reply.status(201).send(await L.createTransfer(db, req.userId, req.body)));
  app.post('/receipts', async (req, reply) => reply.status(201).send(await L.recordReceipt(db, req.userId, req.body)));
  app.get('/paychecks', (req) => L.listPaychecks(db, req.userId, z.object({ incomeId: z.string().uuid().optional() }).parse(req.query).incomeId));
  app.get('/paychecks/pending', (req) => L.pendingPaychecks(db, req.userId));
  app.post('/paychecks/skip', async (req, reply) => { await L.skipPaycheck(db, req.userId, req.body); return reply.status(204).send(); });
  app.post('/accounts/:id/contributions', async (req, reply) => { await A.addContribution(db, req.userId, id(req.params), req.body); return reply.status(204).send(); });
  app.post('/accounts/:id/limits', async (req, reply) => { await A.addCreditLimit(db, req.userId, id(req.params), req.body); return reply.status(204).send(); });
  app.delete('/limits/:id', async (req, reply) => { await A.deleteCreditLimit(db, req.userId, id(req.params)); return reply.status(204).send(); });
  app.get('/accounts/:id/clearables', (req) => L.listClearables(db, req.userId, id(req.params)));
  app.post('/accounts/:id/reconcile', async (req, reply) => { await L.reconcile(db, req.userId, id(req.params), req.body); return reply.status(204).send(); });
  app.post('/clear', async (req, reply) => { await L.setClear(db, req.userId, req.body); return reply.status(204).send(); });
  app.patch('/ledger/:id', (req) => L.updateLedger(db, req.userId, id(req.params), req.body));
  app.delete('/ledger/:id', async (req, reply) => {
    await L.deleteLedger(db, req.userId, id(req.params));
    return reply.status(204).send();
  });

  // ---- Backups & export ----
  app.get('/export', async (req, reply) => {
    reply.header('Content-Disposition', `attachment; filename="personal-finance-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    return K.exportAll(db, req.userId);
  });
  app.get('/export/:name', async (req, reply) => {
    const { name } = z.object({ name: z.string() }).parse(req.params);
    const which = z.enum(K.CSV_EXPORTS).parse(name.replace(/\.csv$/, ''));
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="${which}-${new Date().toISOString().slice(0, 10)}.csv"`);
    return '\uFEFF' + (await K.exportCsv(db, req.userId, which));
  });
  app.post('/import', { bodyLimit: 50_000_000 }, async (req) => ({ restored: await K.restoreAll(db, req.userId, req.body, backupDir) }));
  app.get('/backups', async () => ({ dir: backupDir, latest: K.latestBackup(backupDir) }));
  app.post('/backups', async (req) => ({ file: await K.writeBackup(db, req.userId, backupDir), dir: backupDir }));
}
