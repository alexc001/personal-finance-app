import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '../../..');

/** Minimal .env loader (no dependency). Real environment variables win over the file. */
function loadDotEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trim().startsWith('#')) continue;
    const [, k, v] = m;
    if (k && process.env[k] === undefined) process.env[k] = (v ?? '').replace(/^["']|["']$/g, '');
  }
}
loadDotEnv();

function defaultDataDir(): string {
  // Kept outside OneDrive/Dropbox on purpose: a live database must not be synced while it is open.
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'PersonalFinanceApp', 'data');
  }
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'PersonalFinanceApp', 'data');
  return path.join(process.env.XDG_DATA_HOME ?? path.join(os.homedir(), '.local', 'share'), 'personal-finance-app', 'data');
}

export const config = {
  port: Number(process.env.PORT ?? 5178),
  host: process.env.HOST ?? '127.0.0.1',
  dataDir: process.env.DATA_DIR || defaultDataDir(),
  databaseUrl: process.env.DATABASE_URL || null,
  isProd: (process.env.NODE_ENV ?? 'production') === 'production',
  webDist: process.env.WEB_DIST || path.join(ROOT, 'apps', 'web', 'dist'),
  /** Daily JSON backups. Inside the project folder by default. */
  backupDir: process.env.BACKUP_DIR || path.join(ROOT, 'backups'),
  /** Extra hostnames allowed in the Host header (e.g. a LAN name if you open the app to your network). */
  allowedHosts: (process.env.ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
  migrationsDir: process.env.MIGRATIONS_DIR || path.resolve(here, '../drizzle'),
};
