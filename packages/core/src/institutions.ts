import type { AccountCategory, AccountClass } from './catalog';

/** Popular US institutions for the name picker. Free text is always allowed. */
const BANKS = ['Ally Bank', 'American Express', 'Bank of America', 'Capital One', 'Charles Schwab Bank', 'Chase', 'Citi', 'Citizens Bank',
  'Discover', 'Fifth Third Bank', 'Huntington', 'KeyBank', 'M&T Bank', 'Marcus by Goldman Sachs', 'Navy Federal Credit Union', 'PNC',
  'Santander', 'SoFi', 'TD Bank', 'Truist', 'U.S. Bank', 'USAA', 'Webster Bank', 'Wells Fargo'];
const CARDS = ['American Express', 'Apple Card', 'Bank of America', 'Barclays', 'Capital One', 'Chase', 'Citi', 'Discover',
  'Navy Federal Credit Union', 'Synchrony', 'U.S. Bank', 'USAA', 'Wells Fargo'];
const BROKERAGES = ['Charles Schwab', 'E*TRADE', 'Fidelity', 'Interactive Brokers', 'Merrill Edge', 'Public', 'Robinhood', 'SoFi Invest',
  'Vanguard', 'Webull', 'Betterment', 'Wealthfront', 'M1 Finance'];
const RETIREMENT = ['Fidelity', 'Vanguard', 'Charles Schwab', 'Empower', 'Principal', 'T. Rowe Price', 'TIAA', 'Merrill', 'Voya',
  'John Hancock', 'Robinhood', 'HealthEquity', 'HSA Bank', 'Lively', 'Optum Bank'];
const LOANS = ['Aidvantage', 'Edfinancial', 'MOHELA', 'Nelnet', 'Central Research (CRI)', 'Navient', 'Sallie Mae', 'SoFi', 'Earnest',
  'Laurel Road', 'College Ave', 'Ally Auto', 'Capital One Auto', 'Chase Auto', 'Toyota Financial Services', 'Honda Financial Services',
  'Rocket Mortgage', 'Mr. Cooper', 'Wells Fargo', 'Chase', 'LightStream', 'Upstart', 'Marcus by Goldman Sachs', 'Discover'];

export function institutionsFor(type: { key: string | null; category: AccountCategory; class: AccountClass } | undefined): string[] {
  if (!type) return [];
  const list = type.key === 'credit_card' ? CARDS
    : type.class === 'liability' ? LOANS
      : type.category === 'retirement' ? RETIREMENT
        : type.category === 'investment' ? BROKERAGES
          : BANKS;
  return [...new Set(list)].sort((a, b) => a.localeCompare(b));
}

/** Every institution we know by name, for recognizing them in statements. */
export const KNOWN_INSTITUTIONS: string[] = [...new Set([...BANKS, ...CARDS, ...BROKERAGES, ...RETIREMENT, ...LOANS])];
