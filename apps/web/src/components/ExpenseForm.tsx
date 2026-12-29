import { formatMoney, todayISO } from '@pfa/core';
import { api } from '../lib/api';
import { useTemplates, useWrite } from '../lib/data';
import { Icon } from './Icon';
import { useAddTransaction } from './TransactionDialog';
import { useToast } from './Toast';

/** "Add transaction" plus your one-tap quick adds (logged today, paid with the account you last used). */
export function ExpenseForm() {
  const open = useAddTransaction();
  const toast = useToast();
  const templates = useTemplates();
  const lastAcct = (() => { try { return localStorage.getItem('pfa.last.spend'); } catch { return null; } })();
  const useTemplate = useWrite((t: { amountCents: number; categoryId: string | null; name: string }) =>
    api.createExpense({ amountCents: t.amountCents, categoryId: t.categoryId, occurredOn: todayISO(), merchant: t.name, accountId: lastAcct }));
  const delTemplate = useWrite((id: string) => api.deleteTemplate(id));
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
      <button className="primary" onClick={() => open({ mode: 'spent' })}><Icon name="plus" size={16} /> Add transaction</button>
      {!!templates.data?.length && <span className="small muted" style={{ marginLeft: 6 }}>Quick add:</span>}
      {templates.data?.map((t) => (
        <span key={t.id} className="tag" style={{ padding: 0, overflow: 'hidden' }}>
          <button className="ghost small" style={{ minHeight: 30, padding: '2px 10px' }} title={`Log ${formatMoney(t.amountCents)} today`}
            onClick={() => useTemplate.mutate(t, { onSuccess: () => toast(`Logged ${t.name}`) })}>{t.name} · {formatMoney(t.amountCents, { decimals: t.amountCents % 100 ? 2 : 0 })}</button>
          <button className="ghost" style={{ minHeight: 30, padding: '2px 8px' }} aria-label={`Remove ${t.name} quick add`} onClick={() => delTemplate.mutate(t.id)}>×</button>
        </span>
      ))}
    </div>
  );
}
