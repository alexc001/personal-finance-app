import { spawn } from 'node:child_process';
import { config } from './config';
import { openDatabase } from './db/client';
import { buildApp } from './app';

async function main() {
  const { db, close, location } = await openDatabase();
  const app = await buildApp(db, { logger: !config.isProd, autoBackup: true });
  const url = `http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`;
  await app.listen({ port: config.port, host: config.host });
  console.log(`\n  Personal Finance is running at ${url}`);
  console.log(`  Data: ${location}`);
  console.log(`  Backups: ${config.backupDir}`);
  console.log('  Press Ctrl+C (or close this window) to stop.\n');
  if (process.env.OPEN_BROWSER === '1') openBrowser(url);
  const stop = async () => {
    await app.close();
    await close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

function openBrowser(url: string) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd[0] as string, cmd[1] as string[], { stdio: 'ignore', detached: true }).unref();
  } catch {
    /* opening a browser is a convenience; the URL is printed above */
  }
}

main().catch((err) => {
  if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    console.error(`\n  Port ${config.port} is already in use. Is the app already open? Close it or set PORT in .env.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
