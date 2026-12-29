import fs from 'node:fs';
import { config } from '../config';
import * as schema from './schema';

/**
 * Local mode: PGlite, a full Postgres compiled to WebAssembly, storing files in DATA_DIR.
 * Nothing to install, and it is the same SQL dialect as hosted Postgres, so the schema and
 * queries move to a server unchanged.
 * Hosted mode (future): set DATABASE_URL and the app uses node-postgres instead.
 */
export async function openDatabase(opts: { dataDir?: string | null; memory?: boolean } = {}) {
  if (config.databaseUrl && !opts.memory && opts.dataDir === undefined) {
    const { Pool } = await import('pg');
    const { drizzle } = await import('drizzle-orm/node-postgres');
    const { migrate } = await import('drizzle-orm/node-postgres/migrator');
    const pool = new Pool({ connectionString: config.databaseUrl });
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: config.migrationsDir });
    return { db: db as unknown as Database, close: () => pool.end(), location: 'DATABASE_URL' };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  const { drizzle } = await import('drizzle-orm/pglite');
  const { migrate } = await import('drizzle-orm/pglite/migrator');
  const dir = opts.memory ? undefined : (opts.dataDir ?? config.dataDir);
  if (dir) fs.mkdirSync(dir, { recursive: true });
  const client = dir ? new PGlite(dir) : new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: config.migrationsDir });
  return { db: db as unknown as Database, close: () => client.close(), location: dir ?? 'memory' };
}

import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
/** Works for both drivers: services only use the shared Postgres query builder. */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
