/**
 * Community and donation details shown in the sidebar. Edit here to change them everywhere.
 * Each address was checked against its built-in checksum when it was added (Dec 2026).
 */
export const PUBLISHER = 'AwqsDevelopment';
export const DISCORD_URL = 'https://discord.gg/jRr6AyePdB';

export interface Wallet {
  coin: string;
  ticker: string;
  network: string;
  address: string;
  /** What to tell people before they send. */
  note: string;
  color: string;
}

export const WALLETS: Wallet[] = [
  { coin: 'Ethereum', ticker: 'ETH', network: 'Ethereum mainnet', color: '#627eea',
    address: '0x3AE0bEf449EF581F088bb12eac8b69D206bF0aB0', note: 'Send ETH on Ethereum mainnet only.' },
  { coin: 'Monad', ticker: 'MON', network: 'Monad', color: '#836ef9',
    address: '0x3AE0bEf449EF581F088bb12eac8b69D206bF0aB0', note: 'Same address as Ethereum. Pick the Monad network in your wallet.' },
  { coin: 'Solana', ticker: 'SOL', network: 'Solana', color: '#14f195',
    address: 'Gf3Ms9rbysKkZmBfMbbMdXGBWXECEE5JtGe7RuhSAEfz', note: 'Send SOL on the Solana network only.' },
  { coin: 'Cosmos', ticker: 'ATOM', network: 'Cosmos Hub', color: '#6f7390',
    address: 'cosmos1wks99c885paskauyy3yucgnaarj7yf0ppapsfh', note: 'Send ATOM on the Cosmos Hub. No memo needed.' },
  { coin: 'Litecoin', ticker: 'LTC', network: 'Litecoin', color: '#345d9d',
    address: 'ltc1qfyhxdjpqhy5mahmxklfpge062ty6h04tykn7tt', note: 'Send LTC on the Litecoin network only.' },
];
