// Personal Finance desktop app (AwqsDevelopment).
// Shows a splash screen with a loading bar, starts the app's server inside this process on a free port,
// then opens the main window. Electron bundles its own Node.js, so nothing needs to be installed.
import { app, BrowserWindow, dialog, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
app.setName('Personal Finance');
app.setAppUserModelId('com.awqsdevelopment.personalfinance');

// One copy at a time: a second launch just brings the open window forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// Where things live. This app keeps its own data, separate from the start.bat version
// (that one uses %LOCALAPPDATA%\PersonalFinanceApp), so a new install starts blank.
const resources = app.isPackaged ? process.resourcesPath : path.join(here, 'app');
process.env.NODE_ENV = 'production';
process.env.DATA_DIR = path.join(app.getPath('userData'), 'data');
process.env.BACKUP_DIR = path.join(app.getPath('documents'), 'Personal Finance', 'Backups');
process.env.WEB_DIST = path.join(resources, 'web');
process.env.MIGRATIONS_DIR = path.join(resources, 'drizzle');
const icon = path.join(here, 'build', 'icon.png');

let splash = null;
let win = null;
let server = null;
let quitting = false;

function step(label, percent) {
  splash?.webContents.executeJavaScript(`window.setStep(${JSON.stringify(label)}, ${Number(percent)})`).catch(() => {});
}

function createSplash() {
  splash = new BrowserWindow({
    width: 460, height: 320, frame: false, resizable: false, movable: true, transparent: true,
    show: false, alwaysOnTop: false, skipTaskbar: false, icon, backgroundColor: '#00000000',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  splash.loadFile(path.join(here, 'splash.html'), { query: { v: app.getVersion() } });
  splash.once('ready-to-show', () => splash?.show());
  return new Promise((resolve) => splash.webContents.once('did-finish-load', resolve));
}

function createMain(url) {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 900, minHeight: 600, show: false, icon,
    title: 'Personal Finance', backgroundColor: '#0d1418', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true },
  });
  win.removeMenu();
  // Links to other sites (Discord, a bank's website, the legal pages' links) open in the normal browser.
  const local = new URL(url).origin;
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/i.test(target) && new URL(target).origin !== local) shell.openExternal(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, target) => {
    if (new URL(target).origin !== local) { e.preventDefault(); if (/^https?:/i.test(target)) shell.openExternal(target); }
  });
  win.once('ready-to-show', () => {
    step('Ready', 100);
    setTimeout(() => {
      win?.show();
      win?.focus();
      splash?.destroy();
      splash = null;
    }, 350);
  });
  win.on('closed', () => { win = null; });
  return win.loadURL(url);
}

async function start() {
  await createSplash();
  step('Starting up', 8);
  try {
    // The server is bundled into app/server.mjs (npm run bundle). Imported after the paths above are set.
    const entry = pathToFileURL(path.join(here, 'app', 'server.mjs')).href;
    step('Loading the app', 15);
    const { startDesktopServer } = await import(entry);
    server = await startDesktopServer(step);
    step('Opening your dashboard', 95);
    await createMain(server.url);
  } catch (err) {
    console.error(err);
    const msg = String(err?.message ?? err);
    const locked = /lock|EBUSY|in use/i.test(msg);
    dialog.showErrorBox('Personal Finance could not start',
      (locked ? 'Your data is being used by another copy of the app. Close it and try again.\n\n' : 'Something went wrong while starting.\n\n') +
      `${msg}\n\nYour data folder: ${process.env.DATA_DIR}`);
    app.exit(1);
  }
}

app.on('second-instance', () => {
  const w = win ?? splash;
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});

// Closing the window quits the app completely; nothing keeps running in the background.
app.on('window-all-closed', () => app.quit());
app.on('before-quit', (e) => {
  if (quitting || !server) return;
  e.preventDefault();
  quitting = true;
  server.stop().catch(() => {}).finally(() => app.quit());
});

app.whenReady().then(() => {
  fs.mkdirSync(process.env.BACKUP_DIR, { recursive: true });
  start();
});
