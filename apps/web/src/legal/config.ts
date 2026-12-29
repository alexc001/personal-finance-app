/**
 * Business details filled into the Terms of Service and Privacy Policy
 * (documentation/legal/*.md). Fill these in, and have an attorney review the documents, before launch.
 *
 * Bump VERSION whenever either document changes materially: everyone is asked to accept again,
 * and the accepted version is recorded per user.
 */
export const LEGAL = {
  VERSION: '2026-12-28',
  EFFECTIVE_DATE: 'December 28, 2026',
  APP_NAME: 'Personal Finance',
  COMPANY: 'AwqsDevelopment',
  /** No support email yet: questions go through the Discord community. */
  CONTACT_EMAIL: 'our Discord community (https://discord.gg/jRr6AyePdB)',
  GOVERNING_STATE: 'Connecticut',
  VENUE: 'Fairfield County, Connecticut',
} as const;
