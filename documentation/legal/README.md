# Legal documents: read before launch

These are **drafts** written to fit how the app actually works: free, runs entirely on the user's computer, no bank connections, no accounts, no data sent to AwqsDevelopment, and optional cryptocurrency donations. They were not written by a lawyer. Have a licensed attorney review them before a wide public release.

## Files

| File | What it is | Shown in app |
| --- | --- | --- |
| `terms.md` | Terms of Service | Settings → Legal, and on the accept screen |
| `privacy.md` | Privacy Policy | Settings → Legal |
| `../../apps/web/src/legal/config.ts` | Business details filled into both documents | — |

The app reads these Markdown files when it's built, so after editing them, rebuild (`start.bat`, or `build-app.bat bump` for the desktop app).

## Business details (`apps/web/src/legal/config.ts`)

`COMPANY`, `APP_NAME`, `CONTACT_EMAIL`, `GOVERNING_STATE`, `VENUE`, `EFFECTIVE_DATE` and `VERSION`.

**Bump `VERSION` whenever you change either document.** Anyone who accepted an older version is asked to accept again the next time they open the app.

## Keep the documents true

The Privacy Policy promises that nothing leaves the user's computer. If you ever add something that does (online sync, crash reports, analytics, update checks, a hosted version, payments), update the Privacy Policy and Terms **before** releasing it, and bump `VERSION`.

## Questions for your attorney

1. **Which entity offers the app.** Liability limits protect whoever makes them. Registering AwqsDevelopment as an LLC, separate from you personally, is the usual choice.
2. **Ages 13–17.** The Terms allow 13+ with a parent or guardian's agreement for minors. Confirm that works for a finance app in your state.
3. **Not advice.** Confirm the wording keeps payoff strategies, projections and tips clearly outside investment-adviser and credit-counseling rules.
4. **Donations.** Confirm the donation terms and any tax reporting for crypto you receive.
5. **Copyright and trademark.** Whether to register the copyright (helps with takedowns) and a distinctive app name.

## Already built into the app

- **Accept screen:** on first run, and again whenever `VERSION` changes. It states plainly that the app isn't connected to the user's bank and can be inaccurate, and requires a checkbox. The accepted version and time are stored per user.
- **Links:** Terms, Privacy and "Not financial advice" in the sidebar footer and under Settings → Legal.
- **Statement reader:** shows a "check this against your statement" notice, highlights every value it read, and saves nothing until the user reviews and confirms.
- **Files:** read in the browser and never sent to a server, so the privacy policy's promise holds.
