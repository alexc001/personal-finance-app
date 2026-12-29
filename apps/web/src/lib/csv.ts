import { isISODate, parseMoney } from '@pfa/core';

/** RFC 4180-style CSV parser: quoted fields, escaped quotes, commas and newlines inside quotes, CRLF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; } else q = false;
      } else field += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

/** Accepts 2026-11-29, 11/29/2026, 11/29/26, 2026/11/29. Returns YYYY-MM-DD or null. */
export function parseDate(input: string): string | null {
  const s = input.trim();
  if (isISODate(s)) return s;
  let m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})$/.exec(s);
  if (m) return norm(m[1]!, m[2]!, m[3]!);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) {
    const y = m[3]!.length === 2 ? `20${m[3]}` : m[3]!;
    return norm(y, m[1]!, m[2]!);
  }
  return null;
}
function norm(y: string, mo: string, d: string) {
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return isISODate(iso) ? iso : null;
}

export { parseMoney };

/** Guess which column holds what, from header names. */
export function guessColumn(headers: string[], words: string[]): number {
  const h = headers.map((x) => x.toLowerCase());
  for (const w of words) {
    const i = h.findIndex((x) => x.includes(w));
    if (i >= 0) return i;
  }
  return -1;
}
