import termsRaw from '../../../../documentation/legal/terms.md?raw';
import privacyRaw from '../../../../documentation/legal/privacy.md?raw';
import licenseRaw from '../../../../LICENSE?raw';
import { LEGAL } from './config';

const fill = (md: string) => md.replace(/\{\{(\w+)\}\}/g, (_, k: string) => (k in LEGAL ? String(LEGAL[k as keyof typeof LEGAL]) : `[${k}]`));

export const TERMS_MD = fill(termsRaw);
export const PRIVACY_MD = fill(privacyRaw);
/** The GPL-3.0 text, shown under Legal → Open source license. */
export const LICENSE_TEXT = licenseRaw;

/** The plain-language notice shown on the accept screen and in Settings. */
export const ACCURACY_POINTS = [
  'This app is not connected to your bank, card issuer or lender. It only knows what you type in or import.',
  'Your data stays on this computer. We never receive it, so keep your backups somewhere safe.',
  'Balances, interest, payoff dates and projections are estimates and can be out of date or wrong. Your institution’s statements are the official record.',
  'The statement reader can misread documents. Always check what it finds before saving.',
  'Nothing here is financial, tax or legal advice.',
  'The app is free. Donations are optional gifts: they get you nothing extra and can’t be refunded.',
];
