import {
  BUDGET_GROUP_LABEL, GROUP_EMOJI, defaultCategoryIcon, monthBounds, monthPlan, toMonthly,
  type BudgetGroup, type CategoryDTO, type ExpenseDTO, type IncomeDTO, type RecurringDTO,
} from '@pfa/core';

export type FlowKind = 'income' | 'pool' | 'group' | 'category' | 'bill' | 'left' | 'deficit';
export interface FlowNode { id: string; name: string; kind: FlowKind; group?: BudgetGroup; cents: number; icon?: string }
export interface FlowLink { source: string; target: string; cents: number }

/** At most this many bills are named under one category, and only if each is ≥ 1.2% of income. */
const MAX_BILLS = 4;
const MIN_BILL_SHARE = 0.012;

const GROUPS: BudgetGroup[] = ['fixed', 'debt', 'savings', 'investing', 'variable'];

/**
 * Builds the money-flow graph for one month: income sources → take-home → groups → categories → bills.
 * "plan" uses budgets and bills; "actual" uses bills (assumed paid) plus what you've logged this month.
 * Tiny categories are folded into "Other" so labels stay readable.
 */
export function buildFlow(opts: {
  incomes: IncomeDTO[]; categories: CategoryDTO[]; recurring: RecurringDTO[]; expenses: ExpenseDTO[]; today: string; mode: 'plan' | 'actual';
}): { nodes: FlowNode[]; links: FlowLink[]; incomeCents: number; outCents: number } {
  const { start, end } = monthBounds(opts.today);
  const plan = monthPlan({ incomes: opts.incomes, categories: opts.categories, recurring: opts.recurring, expenses: opts.expenses, today: opts.today });
  const nodes = new Map<string, FlowNode>();
  const links: FlowLink[] = [];
  const add = (n: FlowNode) => { if (!nodes.has(n.id)) nodes.set(n.id, n); return n; };
  const link = (source: string, target: string, cents: number) => { if (cents > 0) links.push({ source, target, cents }); };

  const catIcon = new Map(opts.categories.map((c) => [c.id, c.icon || defaultCategoryIcon(c.name, c.group)]));
  add({ id: 'pool', name: 'Take-home', kind: 'pool', cents: plan.incomeCents, icon: '💰' });
  for (const i of opts.incomes) {
    const c = toMonthly(i.amountCents, i.frequency);
    add({ id: `inc:${i.id}`, name: i.name, kind: 'income', cents: c, icon: '💼' });
    link(`inc:${i.id}`, 'pool', c);
  }

  const billsByCat = new Map<string, RecurringDTO[]>();
  for (const r of opts.recurring) billsByCat.set(r.categoryId, [...(billsByCat.get(r.categoryId) ?? []), r]);
  const spent = new Map<string, number>();
  let uncategorized = 0;
  for (const e of opts.expenses) {
    if (e.occurredOn < start || e.occurredOn > end) continue;
    if (e.categoryId) spent.set(e.categoryId, (spent.get(e.categoryId) ?? 0) + e.amountCents);
    else uncategorized += e.amountCents;
  }

  const totalRef = Math.max(plan.incomeCents, 1);
  let out = 0;
  for (const g of GROUPS) {
    const cats = plan.categories.filter((c) => c.group === g).map((c) => {
      const bills = billsByCat.get(c.id) ?? [];
      const billSum = bills.reduce((t, b) => t + toMonthly(b.amountCents, b.frequency), 0);
      const value = opts.mode === 'plan' ? c.plannedCents : Math.max(billSum, 0) + (spent.get(c.id) ?? 0);
      return { c, bills, value };
    }).filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
    const groupTotal = cats.reduce((t, x) => t + x.value, 0) + (g === 'variable' && opts.mode === 'actual' ? uncategorized : 0);
    if (groupTotal <= 0) continue;
    out += groupTotal;
    add({ id: `grp:${g}`, name: BUDGET_GROUP_LABEL[g], kind: 'group', group: g, cents: groupTotal, icon: GROUP_EMOJI[g] });
    link('pool', `grp:${g}`, groupTotal);
    let other = 0;
    for (const { c, bills, value } of cats) {
      if (value / totalRef < 0.008 && cats.length > 3) { other += value; continue; }
      add({ id: `cat:${c.id}`, name: c.name, kind: 'category', group: g, cents: value, icon: catIcon.get(c.id) });
      link(`grp:${g}`, `cat:${c.id}`, value);
      // Break a category into its bills when there are several (e.g. Utilities → electric, internet, phone).
      const bigBills = bills.filter((b) => toMonthly(b.amountCents, b.frequency) / totalRef >= MIN_BILL_SHARE).length;
      if (bills.length >= 2 && bigBills >= 2) {
        // Show the biggest bills by name; fold the small ones into "+N smaller" so labels never pile up.
        const sorted = bills.map((b) => ({ b, v: toMonthly(b.amountCents, b.frequency) })).sort((x, y) => y.v - x.v);
        const shown = sorted.filter((x, i) => i < MAX_BILLS && x.v / totalRef >= MIN_BILL_SHARE);
        const folded = sorted.slice(shown.length);
        let billTotal = 0;
        for (const { b, v } of shown) {
          billTotal += v;
          add({ id: `bill:${b.id}`, name: b.name, kind: 'bill', group: g, cents: v, icon: catIcon.get(c.id) });
          link(`cat:${c.id}`, `bill:${b.id}`, v);
        }
        if (folded.length) {
          const v = folded.reduce((t, x) => t + x.v, 0);
          billTotal += v;
          add({ id: `more:${c.id}`, name: folded.length === 1 ? folded[0]!.b.name : `${folded.length} smaller ${c.name.toLowerCase()}`, kind: 'bill', group: g, cents: v, icon: catIcon.get(c.id) });
          link(`cat:${c.id}`, `more:${c.id}`, v);
        }
        const rest = value - billTotal;
        if (rest > 0) {
          add({ id: `rest:${c.id}`, name: opts.mode === 'plan' ? 'Other planned' : 'Logged spending', kind: 'bill', group: g, cents: rest });
          link(`cat:${c.id}`, `rest:${c.id}`, rest);
        }
      }
    }
    if (g === 'variable' && opts.mode === 'actual' && uncategorized > 0) other += uncategorized;
    if (other > 0) {
      add({ id: `other:${g}`, name: `Other ${BUDGET_GROUP_LABEL[g].toLowerCase()}`, kind: 'category', group: g, cents: other, icon: '🧩' });
      link(`grp:${g}`, `other:${g}`, other);
    }
  }
  const left = plan.incomeCents - out;
  if (left > 0) {
    add({ id: 'left', name: opts.mode === 'plan' ? 'Unplanned (yours to spend)' : 'Not spent yet', kind: 'left', cents: left, icon: '✨' });
    link('pool', 'left', left);
  } else if (left < 0) {
    add({ id: 'deficit', name: 'Over income', kind: 'deficit', cents: -left, icon: '⚠️' });
    link('deficit', 'pool', -left);
  }
  return { nodes: [...nodes.values()], links, incomeCents: plan.incomeCents, outCents: out };
}
