/**
 * Entry point for the desktop app (desktop/main.mjs). The shell sets DATA_DIR, BACKUP_DIR, WEB_DIST and
 * MIGRATIONS_DIR before importing this, then calls startDesktopServer and reports each step on the
 * splash screen's loading bar.
 */
import { config } from './config';
import { openDatabase } from './db/client';
import { buildApp } from './app';

export type Step = (label: string, percent: number) => void;

export async function startDesktopServer(step: Step) {
  step('Opening your data', 30);
  const { db, close, location } = await openDatabase();
  step('Getting your accounts ready', 70);
  const app = await buildApp(db, { logger: false, autoBackup: true });
  // Port 0 = whatever is free, so it never clashes with start.bat or another program.
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  step('Almost there', 90);
  return {
    url: `http://127.0.0.1:${port}`,
    dataDir: location,
    backupDir: config.backupDir,
    stop: async () => { await app.close(); await close(); },
  };
}
