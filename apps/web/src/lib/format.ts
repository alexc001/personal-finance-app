import { daysBetween, formatDate, todayISO, type ISODate } from '@pfa/core';

export function relativeAge(asOf: ISODate | null): { text: string; tone: 'good' | 'warn' | 'bad' | '' } {
  if (!asOf) return { text: 'No balance yet', tone: 'bad' };
  const d = daysBetween(asOf, todayISO());
  if (d <= 0) return { text: 'Today', tone: 'good' };
  if (d === 1) return { text: 'Yesterday', tone: 'good' };
  if (d < 14) return { text: `${d} days ago`, tone: 'good' };
  if (d <= 35) return { text: formatDate(asOf, 'short'), tone: '' };
  return { text: `${formatDate(asOf)} · update`, tone: 'warn' };
}

export const CATEGORY_COLOR: Record<string, string> = {
  cash: 'var(--s-cash)',
  investment: 'var(--s-investment)',
  retirement: 'var(--s-retirement)',
  other_asset: 'var(--s-other)',
  debt: 'var(--s-debt)',
};
