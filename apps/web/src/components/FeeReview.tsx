import { useEffect, useMemo, useState } from 'react';
import { feeFieldsFor, statementHint, type AccountDTO, type AccountTypeDTO } from '@pfa/core';
import { api } from '../lib/api';
import { useWrite } from '../lib/data';
import { needsFeeReview } from '../lib/accountKinds';
import { Dialog } from './Dialog';
import { FeeFields, allAnswered, type FeeValues } from './FeeFields';
import { useToast } from './Toast';

const SNOOZE_KEY = 'pfa.feeReviewSnoozed';

/**
 * Walks through every account whose fees were never confirmed, one at a time.
 * Opens by itself on the Overview until each one is answered; "Remind me later" only lasts this session.
 */
export function FeeReview({ rows }: { rows: (AccountDTO & { type: AccountTypeDTO })[] }) {
  const pending = useMemo(() => rows.filter((r) => needsFeeReview(r, r.type)), [rows]);
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);
  const [values, setValues] = useState<FeeValues>({});
  const [tried, setTried] = useState(false);
  const toast = useToast();

  useEffect(() => {
    let snoozed = false;
    try { snoozed = sessionStorage.getItem(SNOOZE_KEY) === '1'; } catch { /* no storage: ask every time */ }
    if (pending.length && !snoozed) setOpen(true);
  }, [pending.length]);

  const current = pending[Math.min(idx, pending.length - 1)];
  useEffect(() => {
    if (!current) return;
    setValues({ annualFeeCents: current.annualFeeCents, monthlyFeeCents: current.monthlyFeeCents, lateFeeCents: current.lateFeeCents, overdraftFeeCents: current.overdraftFeeCents });
    setTried(false);
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useWrite((p: { id: string; v: FeeValues }) => api.updateAccount(p.id, p.v));
  if (!pending.length || !current) return null;
  const fields = feeFieldsFor(current.type);
  const close = () => {
    try { sessionStorage.setItem(SNOOZE_KEY, '1'); } catch { /* ignore */ }
    setOpen(false);
  };
  const submit = () => {
    setTried(true);
    if (!allAnswered(fields, values)) return;
    const payload = Object.fromEntries(fields.map((f) => [f, values[f]]));
    save.mutate({ id: current.id, v: payload }, {
      onSuccess: () => {
        if (pending.length === 1) { toast('All fees checked'); setOpen(false); }
        // The list shrinks after refresh; keep idx pointing at the next unreviewed account.
        else setIdx((i) => Math.min(i, pending.length - 2));
      },
    });
  };

  return (
    <>
      <div className="banner" style={{ marginBottom: 16 }}>
        <b>{pending.length} account{pending.length === 1 ? '' : 's'} still need{pending.length === 1 ? 's' : ''} a fee check.</b>
        <span>Fees are easy to forget and they add up.</span>
        <span className="spacer" />
        <button onClick={() => setOpen(true)}>Check fees now</button>
      </div>
      <Dialog open={open} title={`Check your fees (${Math.min(idx, pending.length - 1) + 1} of ${pending.length})`} onClose={close} footer={
        <>
          <button onClick={close}>Remind me later</button>
          {pending.length > 1 && <button onClick={() => setIdx((i) => (i + 1) % pending.length)}>Skip this one</button>}
          <button className="primary" onClick={submit} disabled={save.isPending}>{pending.length === 1 ? 'Save' : 'Save & next'}</button>
        </>
      }>
        <div className="form-grid">
          <div className="full">
            <div style={{ fontWeight: 600, fontSize: 16 }}>{current.name}</div>
            <div className="small muted">{current.type.label}{current.institution ? ` · ${current.institution}` : ''}</div>
          </div>
          <div className="tip"><b>Open your latest statement for this account.</b> {statementHint(current.type)}</div>
          <FeeFields fields={fields} values={values} onChange={setValues} showErrors={tried} />
          {save.error && <div className="error-box full">{(save.error as Error).message}</div>}
        </div>
      </Dialog>
    </>
  );
}
