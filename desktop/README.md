# Personal Finance desktop app

The installable Windows app, made by AwqsDevelopment. It's the same app as `start.bat`, wrapped in
[Electron](https://www.electronjs.org/), which bundles its own Node.js and browser window, so the person
installing it doesn't need anything else.

## Releasing a new version

1. **Make and test your changes** with `start.bat` (it uses your own test data, not the desktop app's).
2. **If you changed the Terms or Privacy Policy**, raise `VERSION` and `EFFECTIVE_DATE` in
   `apps/web/src/legal/config.ts` so everyone is asked to accept the new text.
3. **If the project is in OneDrive or Dropbox, pause syncing**, so the build doesn't slow your computer down.
4. **Double-click `build-app.bat`.** It shows the current version and asks:
   - **Y**: a new release you'll share. The version goes up one step (1.0.0 to 1.0.1) before building.
   - **N**: rebuild the same version, for testing or a fix nobody has downloaded yet.
5. **Wait for "Done!"** (a few minutes). `desktop\release` opens with:
   - `Personal Finance Setup 1.0.1.exe`: the installer. This is the one to share.
   - `Personal Finance 1.0.1 Portable.exe`: runs without installing.
6. **Test it yourself**: run the new Setup over your installed copy. Your data stays. The loading screen
   shows the version in its bottom corner (v1.0.1), and the updated terms appear if you changed them.
7. **Publish** the Setup file in your official place (for example, a GitHub release named `v1.0.1`) with a
   short list of what changed.
8. **Resume syncing** if you paused it.

From a terminal you can skip the question: `build-app.bat bump` (new version) or `build-app.bat same`.

For bigger releases, raise the middle number by hand in `desktop/package.json` (1.0.5 to 1.1.0) and answer **N**.

## How it starts

1. A splash screen with a loading bar appears straight away.
2. The app's server starts inside the app on a free port (only reachable from this computer), opens the
   database and applies any updates.
3. The main window opens. Closing it quits the app completely.

## Where everything goes

| What | Where | Removed when uninstalling? |
| --- | --- | --- |
| The app itself | `%LOCALAPPDATA%\Programs\Personal Finance` (or the folder picked during install) | Always |
| Desktop and Start Menu shortcuts | Desktop, Start Menu | Always |
| Your data (accounts, balances, bills, settings) | `%APPDATA%\Personal Finance` | Only if you say **Yes** to the first question |
| Automatic daily backups | `Documents\Personal Finance\Backups` | Only if you also say **Yes** to the second question |
| Files you export or save (backups you download, CSV/Excel exports) | Wherever you saved them, usually Downloads | Never |

The portable .exe unpacks itself to a temporary folder each time it runs and removes it when closed. It saves data
to the same places as the installed app.

The `start.bat` version keeps separate data in `%LOCALAPPDATA%\PersonalFinanceApp` and backups in
`Banking_App\backups`, so the desktop app never touches it.

## Uninstalling

Windows Settings → Apps → Installed apps → Personal Finance → Uninstall. The uninstaller removes the app and its
shortcuts, then asks two questions (both default to **No**):

1. **Delete your Personal Finance data?** Yes erases accounts, balances, bills and settings. No keeps them, so
   reinstalling brings everything back.
2. **Also delete the automatic backups?** Asked only after Yes to the first. No keeps them as a safety copy.

Exported files are never deleted. Installing a newer version over an older one never asks and never deletes
anything (the uninstall questions are in `build/installer.nsh`).

## Files here

| File | Purpose |
| --- | --- |
| `main.mjs` | The app shell: splash, server start-up, main window, opening outside links in your browser |
| `splash.html` | The loading screen |
| `scripts/bundle.mjs` | Packs the server into `app/server.mjs` and copies the web app and database updates |
| `build/icon.ico`, `build/icon.png` | App icon |
| `build/installer.nsh` | The uninstaller's two questions about deleting data and backups |
| `package.json` | Version number and installer settings (under `"build"`) |

`app/`, `node_modules/` and `release/` are generated; don't edit them.

## Notes

- **"Windows protected your PC"**: shown for apps without a code-signing certificate. Click
  *More info → Run anyway*. A certificate removes it; worth getting before a wide release.
- **Testing without packaging**: `cd desktop` then `npm start` opens the app window from source.
- **Mac**: a Mac build has to be made on a Mac (`npx electron-builder --mac`).
