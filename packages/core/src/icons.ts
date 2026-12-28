/**
 * Default emoji for accounts and budget categories, so the app is scannable at a glance.
 * Users can pick their own; these are only used when they haven't.
 */
import type { AccountCategory } from './catalog';
import type { BudgetGroup } from './calc/budget';

const TYPE_ICON: Record<string, string> = {
  checking: '🏦', savings: '🐷', hysa: '🐷', money_market: '💵', cd: '🔒',
  brokerage: '📈', roth_ira: '🌱', traditional_ira: '🏖️', '401k': '🏖️', '403b': '🏖️', hsa: '🩺', other_asset: '💎',
  student_loan_federal: '🎓', student_loan_private: '🎓', personal_loan: '🤝', auto_loan: '🚗', mortgage: '🏠',
  credit_card: '💳', other_debt: '🧾',
};
const CATEGORY_FALLBACK: Record<AccountCategory, string> = {
  cash: '💵', investment: '📈', retirement: '🏖️', other_asset: '💎', debt: '🧾',
} as Record<AccountCategory, string>;

export function defaultAccountIcon(type: { key: string | null; category: AccountCategory } | undefined): string {
  if (!type) return '💰';
  return (type.key && TYPE_ICON[type.key]) || CATEGORY_FALLBACK[type.category] || '💰';
}

const NAME_ICON: [RegExp, string][] = [
  [/rent|mortgage|housing|home/i, '🏠'], [/utilit|electric|power|gas & electric|water/i, '💡'], [/internet|wifi|broadband/i, '🌐'],
  [/phone|mobile|cell/i, '📱'], [/insurance/i, '🛡️'], [/car payment|auto|vehicle/i, '🚗'], [/subscri|stream/i, '🔁'],
  [/grocer|food at home|supermarket/i, '🛒'], [/restaurant|dining|eating out|takeout|coffee/i, '🍽️'], [/\bgas\b|fuel/i, '⛽'],
  [/shopping|clothes|clothing/i, '🛍️'], [/entertain|\bfun\b|games|movies/i, '🎬'], [/travel|vacation|trip/i, '✈️'],
  [/personal|self care|hair|gym|fitness/i, '💆'], [/medical|health|doctor|pharmacy|dental/i, '💊'],
  [/student loan/i, '🎓'], [/credit card/i, '💳'], [/loan|debt/i, '🧾'], [/emergency/i, '🧯'], [/down payment|house fund/i, '🏡'],
  [/saving/i, '🐷'], [/roth|ira|401|retire/i, '🏖️'], [/brokerage|invest|stock/i, '📈'], [/gift|donat|charity/i, '🎁'],
  [/pet|dog|cat\b/i, '🐾'], [/kid|child|daycare|school|tuition|education/i, '🧒'], [/transport|transit|uber|lyft|parking|toll/i, '🚌'],
  [/tax/i, '🏛️'], [/business|work/i, '💼'],
];
const GROUP_ICON: Record<BudgetGroup, string> = { fixed: '📌', variable: '🛒', debt: '🧾', savings: '🐷', investing: '📈' };

export function defaultCategoryIcon(name: string, group: BudgetGroup): string {
  for (const [re, icon] of NAME_ICON) if (re.test(name)) return icon;
  return GROUP_ICON[group];
}

export const GROUP_EMOJI = GROUP_ICON;

/** Curated choices for the icon picker. Any single emoji can also be typed in. */
export const ICON_CHOICES: string[] = [
  '💰', '💵', '🏦', '🐷', '💳', '📈', '🏖️', '🌱', '🩺', '💎', '🔒', '🪙',
  '🎓', '🚗', '🏠', '🤝', '🧾', '🏡', '🧯', '🎯',
  '🛒', '🍽️', '☕', '⛽', '🛍️', '🎬', '🎮', '✈️', '🏨', '💆', '🏋️', '💊',
  '💡', '🌐', '📱', '🛡️', '🔁', '📺', '🎵', '📦', '🐾', '🧒', '🎁', '🚌', '🏛️', '💼', '🔧', '📚',
];

/** A short, safe icon value: one emoji or up to two letters. */
export function cleanIcon(s: string | null | undefined): string | null {
  const t = (s ?? '').trim();
  if (!t) return null;
  const parts = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)].map((x) => x.segment);
  return parts.slice(0, /\p{Extended_Pictographic}/u.test(parts[0] ?? '') ? 1 : 2).join('');
}
