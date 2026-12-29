import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountDTO, AccountForCalc, AccountTypeDTO } from '@pfa/core';
import { api } from './api';

export const keys = {
  types: ['account-types'] as const,
  accounts: ['accounts'] as const,
  account: (id: string) => ['accounts', id] as const,
  snapshots: ['snapshots'] as const,
};

export const useAccountTypes = () => useQuery({ queryKey: keys.types, queryFn: api.accountTypes });
export const useAccounts = () => useQuery({ queryKey: keys.accounts, queryFn: api.accounts });
export const useAccount = (id: string) => useQuery({ queryKey: keys.account(id), queryFn: () => api.account(id), enabled: !!id });
export const useSnapshots = () => useQuery({ queryKey: keys.snapshots, queryFn: api.snapshots });
export const useIncome = () => useQuery({ queryKey: ['income'], queryFn: api.income });
export const useCategories = () => useQuery({ queryKey: ['categories'], queryFn: api.categories });
export const useRecurring = () => useQuery({ queryKey: ['recurring'], queryFn: api.recurring });
export const useExpenses = (from: string, to: string) => useQuery({ queryKey: ['expenses', from, to], queryFn: () => api.expenses(from, to) });
export const useActivity = (q: { from?: string; to?: string; accountId?: string } = {}) => useQuery({ queryKey: ['activity', q], queryFn: () => api.activity(q) });
export const usePendingPaychecks = () => useQuery({ queryKey: ['paychecks', 'pending'], queryFn: api.pendingPaychecks });
export const usePaychecks = () => useQuery({ queryKey: ['paychecks'], queryFn: () => api.paychecks() });
export const useScenarios = () => useQuery({ queryKey: ['scenarios'], queryFn: api.scenarios });
export const useTemplates = () => useQuery({ queryKey: ['templates'], queryFn: api.templates });
export const useReviews = () => useQuery({ queryKey: ['reviews'], queryFn: api.reviews });

/** Any write can change balances, history and type counts, so refresh them all. Cheap at personal-finance scale. */
export function useInvalidateAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useWrite<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
  const invalidate = useInvalidateAll();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidate() });
}

export type AccountRow = AccountDTO & { type: AccountTypeDTO; calc: AccountForCalc };

/** Joins accounts with their types into the shape @pfa/core calculates on. */
export function useAccountRows() {
  const accounts = useAccounts();
  const types = useAccountTypes();
  const rows = useMemo<AccountRow[] | undefined>(() => {
    if (!accounts.data || !types.data) return undefined;
    const byId = new Map(types.data.map((t) => [t.id, t]));
    return accounts.data.flatMap((a) => {
      const type = byId.get(a.typeId);
      if (!type) return [];
      const calc: AccountForCalc = {
        id: a.id, class: type.class, category: type.category, rateKind: type.rateKind, dayCount: type.dayCount,
        balanceCents: a.balanceCents, balanceAsOf: a.balanceAsOf, ratePpm: a.ratePpm, contributionCents: a.contributionCents,
        contributionFrequency: a.contributionFrequency, employerContributionCents: a.employerContributionCents,
        contributedCents: a.contributedCents, employerContributedCents: a.employerContributedCents,
        creditLimitCents: a.creditLimitCents,
        promoRatePpm: a.promoRatePpm, promoEndsOn: a.promoEndsOn,
        annualFeeCents: a.annualFeeCents, monthlyFeeCents: a.monthlyFeeCents,
      };
      return [{ ...a, type, calc }];
    });
  }, [accounts.data, types.data]);
  return {
    rows,
    types: types.data,
    isLoading: accounts.isLoading || types.isLoading,
    error: accounts.error ?? types.error,
  };
}
