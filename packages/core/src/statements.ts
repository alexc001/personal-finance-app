/**
 * Reads the text of a financial statement (credit card, loan, bank or investment) and pulls out
 * the figures this app tracks. Pure text in, findings out; the PDF text extraction happens in
 * the browser. Every finding keeps the line it came from so the user can check it against the
 * statement before anything is saved.
 *
 * This is pattern matching, not magic: statement layouts vary, so anything not found is simply
 * left blank for the user to fill in.
 */
import type { ISODate } from './dates';
import type { Cents } from './money';
import { KNOWN_INSTITUTIONS } from './institutions';

export type StatementKind = 'credit_card' | 'loan' | 'bank' | 'investment' | 'unknown';

export interface Found<T> { value: T; line: string }

export interface StatementTxn {
  date: ISODate;
  description: string;
  /** Always positive. */
  amountCents: Cents;
  /** 'out' = money spent or charged, 'in' = payment, deposit, refund or credit. */
  direction: 'out' | 'in';
  line: string;
}

export interface StatementFindings {
  kind: StatementKind;
  institution: Found<string> | null;
  last4: Found<string> | null;
  statementDate: Found<ISODate> | null;
  balance: Found<Cents> | null;
  minimumPayment: Found<Cents> | null;
  dueDate: Found<ISODate> | null;
  /** Purchase APR / loan interest rate / savings APY, in ppm (4.5% = 45000). */
  rate: Found<number> | null;
  creditLimit: Found<Cents> | null;
  interestCharged: Found<Cents> | null;
  fees: { late: Found<Cents> | null; annual: Found<Cents> | null; overdraft: Found<Cents> | null; monthly: Found<Cents> | null };
  transactions: StatementTxn[];
  /** True when the PDF had almost no text (a scan or photo), so nothing could be read. */
  looksScanned: boolean;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MON = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?';

/** A money amount: $1,234.56, -$12.00, ($12.00), 12.00 CR, 1,234.56- */
const MONEY_RE = /\(?-?\$\s?\d{1,3}(?:,\d{3})+(?:\.\d{2})?\)?(?:\s?(?:CR|DR)\b|-(?!\d))?|\(?-?\$?\s?\d{1,3}(?:,\d{3})*(?:\.\d{2})\)?(?:\s?(?:CR|DR)\b|-(?!\d))?|\(?-?\$\s?\d+(?:\.\d{2})?\)?/gi;
const DATE_RES: RegExp[] = [
  /\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g,
  new RegExp(`\\b(${MON})\\s+(\\d{1,2}),?\\s+(\\d{4})\\b`, 'gi'),
  /\b(\d{4})-(\d{2})-(\d{2})\b/g,
];

const pad = (n: number) => String(n).padStart(2, '0');
const validDate = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1990 && y <= 2100;

/** Parses one money token into signed cents (credits negative). */
export function moneyToken(tok: string): Cents | null {
  let t = tok.trim();
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
  if (/\s?CR$/i.test(t)) { neg = true; t = t.replace(/\s?CR$/i, ''); }
  t = t.replace(/\s?DR$/i, '');
  if (t.endsWith('-')) { neg = true; t = t.slice(0, -1); }
  if (t.startsWith('-')) { neg = !neg; t = t.slice(1); }
  t = t.replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const c = Math.round(Number(t) * 100);
  return neg ? -c : c;
}

export function moneyIn(line: string): Cents[] {
  const out: Cents[] = [];
  for (const m of line.matchAll(MONEY_RE)) {
    // Skip percentages and things glued to letters (e.g. account numbers).
    const after = line.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + 1);
    if (after === '%') continue;
    const v = moneyToken(m[0]);
    if (v != null) out.push(v);
  }
  return out;
}

export function datesIn(line: string): ISODate[] {
  const found: { at: number; d: ISODate }[] = [];
  for (const [k, re] of DATE_RES.entries()) {
    for (const m of line.matchAll(re)) {
      let y: number, mo: number, d: number;
      if (k === 0) { mo = Number(m[1]); d = Number(m[2]); y = Number(m[3]); if (y < 100) y += 2000; }
      else if (k === 1) { mo = MONTHS[m[1]!.toLowerCase().replace('.', '').slice(0, m[1]!.toLowerCase().startsWith('sept') ? 4 : 3)] ?? 0; d = Number(m[2]); y = Number(m[3]); }
      else { y = Number(m[1]); mo = Number(m[2]); d = Number(m[3]); }
      if (validDate(y, mo, d)) found.push({ at: m.index ?? 0, d: `${y}-${pad(mo)}-${pad(d)}` });
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.d);
}

function percentIn(line: string): number | null {
  const m = /(\d{1,2}(?:\.\d{1,4})?)\s?%/.exec(line);
  if (!m) return null;
  const v = Number(m[1]);
  return v >= 0 && v < 100 ? Math.round(v * 10000) : null;
}

/** First amount on the line after the label, or on the next line if the label stands alone. */
function moneyAfter(lines: string[], labels: RegExp[], opts: { exclude?: RegExp } = {}): Found<Cents> | null {
  for (const label of labels) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const m = label.exec(line);
      if (!m || (opts.exclude && opts.exclude.test(line))) continue;
      const rest = line.slice((m.index ?? 0) + m[0].length);
      const here = moneyIn(rest);
      if (here.length) return { value: Math.abs(here[0]!), line };
      const next = lines[i + 1];
      if (next && !/[a-z]{4,}/i.test(next.replace(MONEY_RE, ''))) {
        const n = moneyIn(next);
        if (n.length) return { value: Math.abs(n[0]!), line: `${line} ${next}` };
      }
    }
  }
  return null;
}

function dateAfter(lines: string[], labels: RegExp[], pickLast = false): Found<ISODate> | null {
  for (const label of labels) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const m = label.exec(line);
      if (!m) continue;
      const ds = datesIn(line.slice(m.index ?? 0));
      if (ds.length) return { value: pickLast ? ds[ds.length - 1]! : ds[0]!, line };
      const next = lines[i + 1];
      const nd = next ? datesIn(next) : [];
      if (nd.length) return { value: pickLast ? nd[nd.length - 1]! : nd[0]!, line: `${line} ${next}` };
    }
  }
  return null;
}

/** A statement period written as a range near the top ("October 15, 2026 to November 13, 2026"): the end date. */
function dateRange(lines: string[]): Found<ISODate> | null {
  for (const line of lines.slice(0, 40)) {
    if (/\b(due|payment|opened|since|birth)\b/i.test(line)) continue;
    const ds = datesIn(line);
    if (ds.length >= 2 && /\s(?:-|–|to|through|thru)\s/i.test(line)) return { value: ds[ds.length - 1]!, line };
  }
  return null;
}

function percentAfter(lines: string[], labels: RegExp[], exclude?: RegExp): Found<number> | null {
  for (const label of labels) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      if (!label.test(line) || (exclude && exclude.test(line))) continue;
      const p = percentIn(line.slice(line.search(label)));
      if (p != null) return { value: p, line };
      // A column header ("Interest Rate") with the values in the rows below it.
      if (!/%/.test(line)) {
        for (const next of lines.slice(i + 1, i + 4)) {
          const q = percentIn(next);
          if (q != null) return { value: q, line: `${line} → ${next}` };
        }
      }
    }
  }
  return null;
}

const ALIASES: [RegExp, string][] = [
  [/\bjpmorgan chase\b|\bchase\b/i, 'Chase'], [/\bcitibank\b|\bciti\b/i, 'Citi'], [/\bamerican express\b|\bamex\b/i, 'American Express'],
  [/\bbank of america\b/i, 'Bank of America'], [/\bwells fargo\b/i, 'Wells Fargo'], [/\bcapital one\b/i, 'Capital One'],
  [/\bdiscover\b/i, 'Discover'], [/\bu\.?s\.? bank\b/i, 'U.S. Bank'], [/\bschwab\b/i, 'Charles Schwab'], [/\be\*?trade\b/i, 'E*TRADE'],
];

const AMBIGUOUS: Record<string, RegExp> = {
  Principal: /\bprincipal (?:financial|funds|life)\b|principal\.com/i,
  Public: /\bpublic\.com\b|\bpublic investing\b/i,
  Discover: /\bdiscover (?:bank|card|it|financial|student)\b|discover\.com/i,
  Empower: /\bempower (?:retirement|personal)\b|empower\.com/i,
  Earnest: /\bearnest (?:operations|loans?)\b|earnest\.com/i,
  Upstart: /\bupstart (?:network|loan)\b|upstart\.com/i,
  Lively: /\blively (?:hsa|inc)\b|livelyme\.com/i,
  Merrill: /\bmerrill (?:lynch|edge)\b|\bmerrill\b(?= ?\.com)/i,
  'Merrill Edge': /\bmerrill edge\b/i,
  Huntington: /\bhuntington (?:national )?bank\b/i,
  'Citizens Bank': /\bcitizens bank\b/i,
};

function findInstitution(lines: string[]): Found<string> | null {
  const head = lines.slice(0, 60);
  let best: { name: string; count: number; first: number; line: string } | null = null;
  const consider = (name: string, re: RegExp) => {
    let count = 0; let first = -1; let line = '';
    lines.forEach((l, i) => { if (re.test(l)) { count++; if (first < 0) { first = i; line = l; } } });
    if (!count) return;
    const inHead = first < head.length;
    const score = count + (inHead ? 5 : 0);
    if (!best || score > best.count) best = { name, count: score, first, line };
  };
  for (const name of KNOWN_INSTITUTIONS) {
    // Names that are also everyday words only count with a qualifier ("Principal Financial", "Discover Card").
    const strict = AMBIGUOUS[name];
    if (strict) { consider(name, strict); continue; }
    const core = name.replace(/\(.*\)/, '').replace(/\b(bank|credit union|financial services|by goldman sachs)\b/gi, '').trim();
    if (core.length < 3) continue;
    consider(name, new RegExp(`\\b${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
  }
  for (const [re, name] of ALIASES) consider(name, re);
  const b = best as { name: string; line: string } | null;
  return b ? { value: b.name, line: b.line } : null;
}

function findLast4(lines: string[]): Found<string> | null {
  const res = [
    /(?:ending in|ending|acct(?:ount)?\.?\s*(?:#|no\.?|number)?:?)\s*(?:[x*•.\s-]*)(\d{4})\b/i,
    /(?:[x*•]{2,}[\s-]*){1,4}(\d{4})\b/i,
  ];
  for (const re of res) for (const line of lines) {
    const m = re.exec(line);
    if (m) return { value: m[1]!, line };
  }
  return null;
}

function detectKind(text: string, f: Partial<StatementFindings>): StatementKind {
  const t = text.toLowerCase();
  const score = { credit_card: 0, loan: 0, bank: 0, investment: 0 };
  if (f.creditLimit) score.credit_card += 4;
  if (/minimum payment/.test(t)) score.credit_card += 2;
  if (/\b(purchases?|cash advances?)\b.*\bapr\b|annual percentage rate/.test(t)) score.credit_card += 2;
  if (/new balance/.test(t)) score.credit_card += 1;
  if (/student loan|loan servic|principal balance|unpaid principal|loan (number|id|summary)|outstanding principal|amortiz|federal student aid|escrow/.test(t)) score.loan += 4;
  if (/\bloan\b/.test(t)) score.loan += 1;
  if (/ending balance|beginning balance|deposits and (other )?(additions|credits)|withdrawals|checking|savings|annual percentage yield/.test(t)) score.bank += 2;
  if (/overdraft/.test(t)) score.bank += 1;
  if (/account value|holdings|shares|market value|dividends?|portfolio|securities|contributions this period/.test(t)) score.investment += 3;
  const best = (Object.entries(score) as [StatementKind, number][]).sort((a, b) => b[1] - a[1])[0]!;
  return best[1] >= 2 ? best[0] : 'unknown';
}

const CREDIT_WORDS = /\b(payment[s]? (?:-|–)?\s*thank you|thank you|autopay payment|payment received|deposit|payroll|direct dep|refund|return|credit|interest paid|transfer from|zelle from|reversal|cashback|cash back|rewards)\b/i;
const IN_SECTION = /\b(deposits|credits|additions|payments and (?:other )?credits|payments,? credits)\b/i;
const OUT_SECTION = /\b(withdrawals|debits|purchases?|subtractions|checks paid|card (?:purchases|transactions)|fees charged|atm|electronic withdrawals|other debits)\b/i;

function findTransactions(lines: string[], kind: StatementKind, statementDate: ISODate | null): StatementTxn[] {
  const out: StatementTxn[] = [];
  const endY = statementDate ? Number(statementDate.slice(0, 4)) : new Date().getUTCFullYear();
  const endM = statementDate ? Number(statementDate.slice(5, 7)) : 12;
  let section: 'in' | 'out' | null = null;
  const lead = new RegExp(`^\\s*(?:(\\d{1,2})[/-](\\d{1,2})(?:[/-](\\d{2,4}))?|(${MON})\\s+(\\d{1,2}))\\b\\s*(.*)$`, 'i');
  for (const line of lines) {
    const m = lead.exec(line);
    if (!m) {
      // Headings like "Deposits and Additions" / "Withdrawals" set the direction for the rows below.
      if (line.length < 70 && !moneyIn(line).length) {
        if (IN_SECTION.test(line)) section = 'in';
        else if (OUT_SECTION.test(line)) section = 'out';
      }
      continue;
    }
    let mo: number, d: number, y: number | null = null;
    if (m[1]) { mo = Number(m[1]); d = Number(m[2]); if (m[3]) { y = Number(m[3]); if (y < 100) y += 2000; } }
    else { mo = MONTHS[m[4]!.toLowerCase().slice(0, 3)] ?? 0; d = Number(m[5]); }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) continue;
    // Statements often list "MM/DD" only: use the statement year, or last year for a December row on a January statement.
    if (y == null) y = mo > endM ? endY - 1 : endY;
    let rest = m[6] ?? '';
    // A second leading date (post date) is common on card statements.
    rest = rest.replace(new RegExp(`^(?:\\d{1,2}[/-]\\d{1,2}(?:[/-]\\d{2,4})?|${MON}\\s+\\d{1,2})\\s+`, 'i'), '');
    const amounts = [...rest.matchAll(MONEY_RE)].filter((a) => rest[(a.index ?? 0) + a[0].length] !== '%');
    if (!amounts.length) continue;
    // With a running-balance column, the transaction amount is the second-to-last number.
    const pickIdx = amounts.length >= 2 && (kind === 'bank' || kind === 'investment') ? amounts.length - 2 : amounts.length - 1;
    const tok = amounts[pickIdx]!;
    const cents = moneyToken(tok[0]);
    if (cents == null || cents === 0) continue;
    const description = rest.slice(0, amounts[0]!.index).replace(/\s{2,}/g, ' ').trim();
    if (!description || /^(total|balance|subtotal|beginning|ending|previous|new balance)/i.test(description)) continue;
    // Cards and loans print credits as negatives; bank statements print withdrawals as negatives.
    let direction: 'out' | 'in';
    if (kind === 'credit_card' || kind === 'loan' || kind === 'unknown') direction = cents < 0 || CREDIT_WORDS.test(description) ? 'in' : 'out';
    else if (cents < 0) direction = 'out';
    else if (section) direction = section;
    else direction = CREDIT_WORDS.test(description) ? 'in' : 'out';
    out.push({ date: `${y}-${pad(mo)}-${pad(d)}`, description: description.slice(0, 200), amountCents: Math.abs(cents), direction, line });
  }
  return out;
}

/** Reads statement text (one string per visual line, top to bottom). */
export function parseStatement(lines: string[]): StatementFindings {
  const clean = lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const text = clean.join('\n');
  const looksScanned = text.replace(/\s/g, '').length < 80;

  const creditLimit = moneyAfter(clean, [/\b(?:total )?credit (?:limit|line)\b/i, /\bcredit access line\b/i], { exclude: /available|cash/i });
  const statementDate = dateAfter(clean, [/\b(?:statement )?closing date\b/i, /\bopening\/closing date\b/i, /\bstatement (?:period|date)\b/i, /\bbilling (?:period|cycle)\b/i, /\bfor the period\b/i, /\bperiod ending\b/i], true)
    ?? dateRange(clean)
    ?? dateAfter(clean, [/\bas of\b/i], true);
  const partial = { creditLimit } as Partial<StatementFindings>;
  const kind = detectKind(text, partial);

  const balanceLabels: Record<StatementKind, RegExp[]> = {
    credit_card: [/\bnew balance\b/i, /\bstatement balance\b/i, /\bcurrent balance\b/i, /\btotal balance\b/i],
    loan: [/\b(?:current|outstanding|total|unpaid|loan) (?:principal )?balance\b/i, /\bprincipal balance\b/i, /\bpayoff amount\b/i, /\bbalance\b/i],
    bank: [/\bending (?:daily )?balance\b/i, /\bclosing balance\b/i, /\bbalance on\b/i, /\bcurrent balance\b/i],
    investment: [/\b(?:total )?(?:ending )?account value\b/i, /\bending (?:market )?value\b/i, /\btotal (?:portfolio )?value\b/i, /\bnet account value\b/i],
    unknown: [/\bnew balance\b/i, /\bending balance\b/i, /\bcurrent balance\b/i, /\bbalance\b/i],
  };
  const balance = moneyAfter(clean, balanceLabels[kind], { exclude: /previous|beginning|starting|opening|average|available|minimum|past due|transfer/i });

  const minimumPayment = moneyAfter(clean, [/\bminimum payment(?: due)?\b/i, /\b(?:total |current )?amount due\b/i, /\b(?:monthly |regular )?payment amount\b/i, /\bpayment due\b(?!\s*date)/i], { exclude: /past due amount|date/i })
    ?? moneyAfter(clean, [/\bminimum payment(?: due)?\b/i]);
  const dueDate = dateAfter(clean, [/\bpayment due date\b/i, /\bdue date\b/i, /\bdue (?:by|on)\b/i, /\bpayment due\b/i]);

  const rate = kind === 'bank'
    ? percentAfter(clean, [/annual percentage yield/i, /\bapy\b/i, /interest rate/i])
    : kind === 'investment' ? null
      : percentAfter(clean, [/\bpurchases?\b.*%/i, /\bstandard purchase/i, /\binterest rate\b/i, /annual percentage rate/i, /\bapr\b/i], /cash advance|balance transfer|penalty/i);

  const interestCharged = moneyAfter(clean, [/\btotal interest (?:charged|for this period)\b/i, /\binterest charged\b/i, /\binterest charge on purchases\b/i, /\binterest (?:accrued|paid)\b/i], { exclude: /year|ytd|to date/i });
  const fees = {
    late: moneyAfter(clean, [/\blate (?:payment )?fee\b/i], { exclude: /up to|may|will|if /i }),
    annual: moneyAfter(clean, [/\bannual (?:membership )?fee\b/i], { exclude: /up to|may|will|if /i }),
    overdraft: moneyAfter(clean, [/\b(?:total )?overdraft (?:item )?fees?\b/i], { exclude: /up to|may|will|if |year/i }),
    monthly: moneyAfter(clean, [/\bmonthly (?:service|maintenance) fee\b/i, /\bmaintenance fee\b/i], { exclude: /up to|may|will|if |waive|avoid/i }),
  };

  return {
    kind,
    institution: findInstitution(clean),
    last4: findLast4(clean),
    statementDate,
    balance,
    minimumPayment: kind === 'bank' || kind === 'investment' ? null : minimumPayment,
    dueDate: kind === 'bank' || kind === 'investment' ? null : dueDate,
    rate,
    creditLimit: kind === 'credit_card' ? creditLimit : null,
    interestCharged,
    fees,
    // Loan and investment statements list loans/holdings in dated rows that aren't spending.
    transactions: kind === 'loan' || kind === 'investment' ? [] : findTransactions(clean, kind, statementDate?.value ?? null),
    looksScanned,
  };
}

/** Matches a transaction description to one of the user's category names, by common merchant words. */
const CATEGORY_HINTS: [RegExp, string[]][] = [
  [/whole foods|trader joe|kroger|safeway|aldi|stop ?& ?shop|shoprite|publix|wegmans|h-?e-?b\b|food lion|giant|market basket|grocery|supermarket|instacart/i, ['groceries', 'grocery', 'food']],
  [/doordash|uber ?eats|grubhub|starbucks|dunkin|mcdonald|chipotle|restaurant|cafe|coffee|pizza|burger|taco|sushi|diner|bar & grill|panera|chick-?fil/i, ['restaurants', 'dining', 'eating out', 'food']],
  [/shell|exxon|mobil|chevron|\bbp\b|sunoco|citgo|speedway|wawa|marathon|gas ?station|fuel|valero|gulf oil/i, ['gas', 'fuel', 'transportation', 'auto']],
  [/amazon|amzn|target|walmart|best ?buy|costco|ebay|etsy|home depot|lowe'?s|ikea|macy|nordstrom|tj ?maxx|marshalls/i, ['shopping', 'household']],
  [/netflix|spotify|hulu|disney\+|hbo|max\.com|youtube|apple\.com\/bill|icloud|prime video|paramount|peacock|audible|patreon/i, ['subscriptions', 'entertainment']],
  [/steam|playstation|xbox|nintendo|cinema|amc |regal|ticketmaster|eventbrite|concert/i, ['entertainment']],
  [/uber(?! ?eats)|lyft|mta|metro|transit|amtrak|parking|toll|e-?zpass/i, ['transportation', 'travel', 'gas']],
  [/airline|delta air|united air|american air|southwest|jetblue|hotel|marriott|hilton|hyatt|airbnb|expedia|booking\.com/i, ['travel']],
  [/eversource|con ?ed|national grid|pg&e|duke energy|water|electric|utility/i, ['utilities']],
  [/comcast|xfinity|spectrum|optimum|frontier|fios|internet/i, ['internet', 'utilities']],
  [/verizon|t-?mobile|at&t|mint mobile|cricket|visible/i, ['phone', 'utilities']],
  [/cvs|walgreens|rite aid|pharmacy|doctor|dental|hospital|clinic|urgent care|medical/i, ['medical', 'health']],
  [/geico|progressive|state farm|allstate|insurance|liberty mutual/i, ['insurance']],
  [/gym|planet fitness|equinox|salon|barber|spa\b/i, ['personal']],
];

export function guessCategory(description: string, categoryNames: string[]): string | null {
  const lower = categoryNames.map((n) => n.toLowerCase());
  for (const [re, wants] of CATEGORY_HINTS) {
    if (!re.test(description)) continue;
    for (const w of wants) {
      const i = lower.findIndex((n) => n === w || n.includes(w));
      if (i >= 0) return categoryNames[i]!;
    }
  }
  return null;
}
