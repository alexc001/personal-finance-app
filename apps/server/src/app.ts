import fs from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import helmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import { ZodError } from 'zod';
import { config } from './config';
import type { Database } from './db/client';
import { HttpError } from './errors';
import { ensureLocalUser } from './services/users';
import { ensurePosted } from './services/ledger';
import { ensureDefaultCategories } from './services/budget';
import { writeBackup } from './services/backup';
import { registerRoutes } from './routes';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}

export async function buildApp(db: Database, opts: { serveWeb?: boolean; logger?: boolean; backupDir?: string; autoBackup?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, bodyLimit: 1_000_000 });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        upgradeInsecureRequests: null,
      },
    },
  });

  // Only answer requests addressed to this machine by name. Blocks DNS-rebinding, where a web page
  // points its own domain at 127.0.0.1 to read a local app's data from your browser.
  const allowedHosts = new Set(['localhost', '127.0.0.1', '[::1]', ...config.allowedHosts]);
  app.addHook('onRequest', async (req, reply) => {
    const host = (req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
    if (!allowedHosts.has(host)) return reply.status(421).send({ error: 'Unrecognized host' });
  });

  // Writes must be JSON. Browsers can't send JSON cross-site without a CORS preflight (which this app never
  // grants), so this closes off cross-site form posts (CSRF) to the local API.
  app.addHook('onRequest', async (req, reply) => {
    if (!['POST', 'PUT', 'PATCH'].includes(req.method) || !req.url.startsWith('/api/')) return;
    const type = (req.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
    if (type !== 'application/json') return reply.status(415).send({ error: 'Send JSON' });
  });

  // Basic abuse protection. Generous for one person; the hosted version will tighten auth routes.
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });

  // Who is asking? Locally there is one user. In hosted mode an auth hook will set this from the session instead.
  const localUserId = await ensureLocalUser(db);
  await ensureDefaultCategories(db, localUserId);

  // Daily automatic backup: once at start, then every 24 hours while running.
  if (opts.autoBackup) {
    const dir = opts.backupDir ?? config.backupDir;
    const run = () => writeBackup(db, localUserId, dir).catch((e) => app.log.error(e, 'backup failed'));
    await run();
    const timer = setInterval(run, 24 * 60 * 60 * 1000);
    timer.unref();
    app.addHook('onClose', async () => clearInterval(timer));
  }
  app.decorateRequest('userId', '');
  app.addHook('onRequest', async (req) => {
    req.userId = localUserId;
    // Bills and fixed paychecks whose date has arrived are recorded before anything is read (once a day).
    if (req.method === 'GET' && req.url.startsWith('/api/')) await ensurePosted(db, req.userId);
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ error: 'Some fields are not valid', issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
    }
    if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message, details: err.details });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.status(status).send({ error: (err as Error).message });
    app.log.error(err);
    return reply.status(500).send({ error: 'Something went wrong on our side' });
  });

  await app.register(registerRoutes, { prefix: '/api', db, backupDir: opts.backupDir });

  if (opts.serveWeb !== false && fs.existsSync(config.webDist)) {
    await app.register(fastifyStatic, { root: config.webDist, wildcard: false });
    // Client-side routes (e.g. /accounts/123) fall back to index.html.
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api')) return reply.status(404).send({ error: 'Not found' });
      return reply.sendFile('index.html');
    });
  }
  return app;
}
