# Development

## Run from source

- **Windows:** double-click `start.bat`. If Node.js 20+ is missing it installs it with `winget` (approve the prompt). The first run installs dependencies (1–2 minutes); every run builds the app and opens http://127.0.0.1:5178. Keep the window open while you use it.
- **macOS / Linux:** `./start.sh`

`start.bat` keeps its own database in `%LOCALAPPDATA%\PersonalFinanceApp\data` and its backups in `backups\` in the project folder. That's separate from the installed desktop app, so you can test without touching your real data.

> **Cloud-synced folders (OneDrive, Dropbox):** `node_modules` is about 240 MB in 16,000 files. Keep the project outside a synced folder, or pause syncing during the first install. Never put `DATA_DIR` in a synced folder: syncing a database while it's open can corrupt it.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm start` | Run the app on http://127.0.0.1:5178 (serves the last build) |
| `npm run build` | Build the web app into `apps/web/dist` |
| `npm run dev` | Hot-reloading UI on http://localhost:5173 and an auto-restarting API on :5178 |
| `npm test` | Calculation and API tests |
| `npm run typecheck` | TypeScript check of all packages |
| `npm run db:generate` | After editing `apps/server/src/db/schema.ts`, generate a new SQL migration |

## Desktop installer

`build-app.bat` builds `desktop\release\Personal Finance Setup x.y.z.exe`. See [desktop/README.md](../desktop/README.md).

To publish a release on GitHub: create a new release tagged `vX.Y.Z`, paste the matching CHANGELOG section as the notes, and attach the Setup `.exe` as an asset. Don't commit the `.exe` to the repo.

## Configuration

Copy `.env.example` to `.env` to change any of these. All are optional.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `5178` | Port the app listens on |
| `HOST` | `127.0.0.1` | Interface to bind. Keep it local unless you want LAN access. |
| `DATA_DIR` | `%LOCALAPPDATA%\PersonalFinanceApp\data` | Where the local database lives |
| `ALLOWED_HOSTS` | *(unset)* | Extra hostnames the app answers to, comma-separated |
| `BACKUP_DIR` | `backups\` in the project folder | Automatic JSON backups (last 30 kept) |
| `NODE_ENV` | `production` | `development` turns on request logging |
| `OPEN_BROWSER` | *(unset)* | `1` opens the browser after start (start.bat sets this) |

## Database

- PGlite: a full PostgreSQL that runs inside the app. Nothing to install. Migrations in `apps/server/drizzle/` run on every start.
- Backups: a JSON backup is written on start and every 24 hours (last 30 kept). Settings → Backups & export can back up on demand, export JSON/CSV, or restore.
- Reset: stop the app and delete the `DATA_DIR` folder.

## Project layout

```
packages/core   shared math, data shapes, validation (used by server and web)
apps/server     Fastify API + database + serves the built web app
apps/web        React app
desktop         Electron wrapper and Windows installer
documentation   legal texts shown in the app
scripts         dev runner and GitHub packaging
```

## Principles

- Money is integer cents, rates are integer parts-per-million, dates are `YYYY-MM-DD`.
- Balance history is append-only: updating a balance never erases the old one.
- All financial math lives in `@pfa/core`, with tests. Pages and the API don't recompute numbers on their own.

## Contributing

Pull requests are welcome. By contributing you agree your contribution is shared under GPL-3.0. Please run `npm run typecheck` and `npm test` first, and never include real financial data in code, tests or screenshots.
