/**
 * Money is stored and calculated in integer cents. Floats only appear at the edges
 * (user input, display). This avoids 0.1 + 0.2 style drift in sums.
 */
export type Cents = number;

export function toCents(dollars: number): Cents {
  if (!Number.isFinite(dollars)) throw new Error(`Invalid amount: ${dollars}`);
  return Math.round(dollars * 100);
}

export function fromCents(cents: Cents): number {
  return cents / 100;
}

/** Parses user text like "$1,234.56", "1963,43" (comma decimal) or "-50" into cents. Returns null if not a number. */
export function parseMoney(input: string): Cents | null {
  let s = input.trim().replace(/[$\s]/g, '');
  if (!s) return null;
  // A single comma followed by exactly 2 digits and no dot is a decimal comma (e.g. "1963,43").
  if (/^-?\d+,\d{2}$/.test(s)) s = s.replace(',', '.');
  s = s.replace(/,/g, '');
  if (!/^-?\d*\.?\d*$/.test(s) || s === '-' || s === '.') return null;
  const n = Number(s);
  return Number.isFinite(n) ? toCents(n) : null;
}

const fmt = new Map<string, Intl.NumberFormat>();
export function formatMoney(cents: Cents, opts: { decimals?: number; compact?: boolean; sign?: boolean } = {}): string {
  const { decimals = 2, compact = false, sign = false } = opts;
  const key = `${decimals}|${compact}|${sign}`;
  let f = fmt.get(key);
  if (!f) {
    f = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: compact ? 0 : decimals,
      maximumFractionDigits: compact ? 1 : decimals,
      notation: compact ? 'compact' : 'standard',
      signDisplay: sign ? 'exceptZero' : 'auto',
    });
    fmt.set(key, f);
  }
  return f.format(cents / 100);
}

export function sumCents(values: Iterable<Cents>): Cents {
  let t = 0;
  for (const v of values) t += v;
  return t;
}
