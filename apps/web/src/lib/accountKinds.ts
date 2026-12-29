import { feeFieldsFor, tracksContributions, tracksEmployer, type AccountDTO, type AccountTypeDTO } from '@pfa/core';

/** What extra fields and views an account type gets. One place, so the form, detail page and lists agree. */
export function kindOf(type: AccountTypeDTO | undefined) {
  const isCard = type?.key === 'credit_card';
  const contributions = !!type && tracksContributions(type.category);
  return {
    isDebt: type?.class === 'liability',
    isCard,
    contributions,
    employer: !!type && tracksEmployer(type.category),
    isBrokerage: type?.category === 'investment',
  };
}

export const DAY_OPTIONS = Array.from({ length: 31 }, (_, i) => i + 1);
export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]!);
};

/** An account still needs its fees checked when its type has required fees and they were never confirmed. */
export function needsFeeReview(a: AccountDTO, type: AccountTypeDTO | undefined): boolean {
  return !!type && feeFieldsFor(type).length > 0 && !a.feesReviewedOn;
}
