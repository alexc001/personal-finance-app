# Personal Finance

**A free, open-source money app that never connects to your bank and never sends your data anywhere.**

You type in your accounts, balances, bills and spending. The app does the math: what each loan costs you per day, the fastest way to pay down debt, what's left to spend this month, where your net worth is heading. Everything is stored in a database on your own computer.

Made by **AwqsDevelopment**. Licensed under [GPL-3.0](LICENSE).

![Dashboard](docs/screenshots/dashboard.png)

## Why

Most finance apps want your bank login. This one doesn't. There's no account to create, no server, no tracking and no ads. The app works with no internet connection. It only goes online if you click the Discord or Donate links.

## Features

- **Dashboard:** pin the accounts you care about and pick the numbers you want to see at a glance.
- **Accounts:** checking, savings, credit cards, loans, 401(k), IRA, HSA, brokerage and more, each with a full balance history.
- **Credit cards:** limit and limit history, utilization, statement and due dates, pending vs. cleared charges, rewards notes.
- **Loans:** live interest counter, interest per day per loan, avalanche vs. snowball payoff plans, and bills linked to the loans they pay.
- **Budget:** what's planned, what's spent, and what's actually left this month, with a spending pace chart.
- **Income & bills:** paychecks (fixed or variable), recurring bills, transfers and card payments.
- **Retirement:** log your own contributions and employer match by hand.
- **Reports:** net worth over time and a money-flow (Sankey) chart.
- **Simulators:** growth and payoff "what if" calculators.
- **Import:** bring in CSV, Excel or PDF statements, then review before saving.
- **Monthly review**, light and dark themes, and automatic local backups.

| | |
|---|---|
| ![Loans](docs/screenshots/loans.png) | ![Budget](docs/screenshots/budget.png) |
| ![Accounts](docs/screenshots/accounts.png) | ![Transactions](docs/screenshots/transactions.png) |
| ![Loan detail](docs/screenshots/loan-detail.png) | ![Light mode](docs/screenshots/dashboard-light.png) |

*Screenshots use made-up sample data.*

## Download (Windows)

1. Go to **[Releases](../../releases)** and download `Personal Finance Setup x.y.z.exe` from the newest release.
2. Run it.
   - Windows may show **"Windows protected your PC"** because the installer isn't code-signed (signing certificates cost money and this is a free app). Click **More info → Run anyway**.
3. Open **Personal Finance** from the Start menu.

Updates: download the newer Setup from Releases and run it. Your data is kept.

## Where your data lives

| What | Where |
|---|---|
| Your database and settings | `%APPDATA%\Personal Finance\data` |
| Automatic backups (last 30) | `Documents\Personal Finance\Backups` |
| Files you export | Wherever you saved them |

**Uninstalling:** Settings → Apps → Personal Finance → Uninstall. It asks, separately, whether to delete the app's data and its backups (both default to **No**). Files you exported are never touched.

## Build it yourself

You need [Node.js](https://nodejs.org) 20 or newer (`start.bat` can install it for you with `winget`).

| Script | What it does |
|---|---|
| `start.bat` | Runs the app in your browser at http://127.0.0.1:5178. Installs dependencies on first run. Keep the window open while you use it. |
| `build-app.bat` | Builds the Windows installer into `desktop\release\`. Asks whether to bump the version first. |
| `./start.sh` | Same as `start.bat` on macOS/Linux. |

Developer details (commands, configuration, project layout) are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Desktop packaging details are in [desktop/README.md](desktop/README.md).

## Help, bugs and ideas

- Join the Discord: **https://discord.gg/jRr6AyePdB**
- Or open a [GitHub issue](../../issues/new/choose). Please never paste real account numbers or balances.

## Support the project

The app is free. If it helps you, donations are welcome. The addresses are in the app under **Donate**, and in [DONATE.md](DONATE.md).

## Not financial advice

This app is a calculator and a notebook. It can be wrong, and it doesn't know your full situation. Check important numbers against your bank and lender statements. See the Terms in the app.

## License

Copyright © 2026 AwqsDevelopment.

This program is free software: you can redistribute it and/or modify it under the terms of the **GNU General Public License version 3** as published by the Free Software Foundation. It comes with **no warranty**. See [LICENSE](LICENSE).

In short: you can use, study, change and share it. If you share a changed version, you have to share its source code under GPL-3.0 too, keep the copyright notices, and mark what you changed. The name "Personal Finance by AwqsDevelopment" and the logo aren't part of the license, so please don't present a changed version as the official app.
