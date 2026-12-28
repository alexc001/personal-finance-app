# Changelog

All notable changes to Personal Finance. Versions match the Windows installer.

## [Unreleased]

### Changed
- Now open source under **GPL-3.0**. The license is included in the installer and shown in the app under Legal → Open source license.
- Terms updated with an "Open source" section (you'll be asked to accept the updated Terms once).
- Test data replaced with made-up sample data.

## [1.0.3] - 2026-12

### Changed
- Clearer uninstall prompts: they say plainly that only the app's own data is deleted, and that exported files and everything else on your computer are left alone.

## [1.0.2] - 2026-12

### Added
- Uninstaller asks whether to delete the app's data and its backups (both default to No). Updates never ask.

### Changed
- Rewritten Terms of Service and Privacy Policy: free app, no data collected, ages 13+ (with a parent or guardian under 18).
- "Work paycheck" placeholder in the income form.

## [1.0.1] - 2026-12

### Fixed
- Installed app failed to start with "Cannot find package 'pg'".
- `build-app.bat` now asks whether to bump the version.

## [1.0.0] - 2026-12

First desktop release.

- Windows installer with a loading screen; the desktop app starts with a blank data store.
- Accounts with balance history, credit cards (limits, utilization, pending vs. cleared), loans with live interest and payoff plans, budget, income & bills, transfers, retirement contributions with employer match, net worth reports, simulators, CSV/Excel/PDF import, monthly review, automatic local backups, light and dark themes.
- Free, with optional crypto donations and a Discord community.
