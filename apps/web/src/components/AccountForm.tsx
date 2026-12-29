import { useMemo, useState } from 'react';
import {
  ACCOUNT_CATEGORIES, CATEGORY_LABEL, FREQUENCIES, FREQUENCY_LABEL, feeFieldsFor, percentToPpm, ppmToPercent, statementHint, todayISO,
  type AccountDTO, type AccountTypeDTO, type Frequency, defaultAccountIcon,
} from '@pfa/core';
import { FeeFields, allAnswered, type FeeValues } from './FeeFields';
import { InstitutionInput } from './InstitutionInput';
import { ApiError, api } from '../lib/api';
import { useWrite } from '../lib/data';
import { DAY_OPTIONS, kindOf, ordinal } from '../lib/accountKinds';
import { Dialog } from './Dialog';
import { MoneyInput } from './MoneyInput';
import { useToast } from './Toast';
import { IconPicker } from './Glyph';

const RATE_LABEL = {
  apy: { label: 'APY', hint: 'The yield your bank states' },
  expected_return: { label: 'Expected annual return', hint: 'Your assumption. Estimates only, not guaranteed' },
  interest_charged: { label: 'Interest rate', hint: 'APR you are charged' },
  none: { label: 'Rate', hint: 'Optional' },
} as const;

export function AccountForm({ open, onClose, types, account, onSaved }: {
  open: boolean; onClose: () => void; types: AccountTypeDTO[]; account?: AccountDTO; onSaved?: (id: string) => void;
}) {
  const editing = !!account;
  const toast = useToast();
  const [typeId, setTypeId] = useState(account?.typeId ?? types.find((t) => t.key === 'checking')?.id ?? types[0]?.id ?? '');
  const [name, setName] = useState(account?.name ?? '');
  const [icon, setIcon] = useState<string | null>(account?.icon ?? null);
  const [institution, setInstitution] = useState(account?.institution ?? '');
  const [balance, setBalance] = useState<number | null>(editing ? account.balanceCents : null);
  const [asOf, setAsOf] = useState(todayISO());
  const [rate, setRate] = useState(account?.ratePpm != null ? String(ppmToPercent(account.ratePpm)) : '');
  const [contrib, setContrib] = useState<number | null>(account?.contributionCents || null);
  const [freq, setFreq] = useState<Frequency>(account?.contributionFrequency ?? 'none');
  const [employer, setEmployer] = useState<number | null>(account?.employerContributionCents || null);
  const [putIn, setPutIn] = useState<number | null>(null);
  const [employerPutIn, setEmployerPutIn] = useState<number | null>(null);
  const [limit, setLimit] = useState<number | null>(account?.creditLimitCents ?? null);
  const [statementDay, setStatementDay] = useState<number | null>(account?.statementDay ?? null);
  const [dueDay, setDueDay] = useState<number | null>(account?.dueDay ?? null);
  const [promoRate, setPromoRate] = useState(account?.promoRatePpm != null ? String(ppmToPercent(account.promoRatePpm)) : '');
  const [promoEnds, setPromoEnds] = useState(account?.promoEndsOn ?? '');
  const [payoffTarget, setPayoffTarget] = useState(account?.payoffTargetOn ?? '');
  const [fees, setFees] = useState<FeeValues>({
    annualFeeCents: account?.annualFeeCents ?? null, monthlyFeeCents: account?.monthlyFeeCents ?? null,
    lateFeeCents: account?.lateFeeCents ?? null, overdraftFeeCents: account?.overdraftFeeCents ?? null,
  });
  const [tried, setTried] = useState(false);
  const [origPrincipal, setOrigPrincipal] = useState<number | null>(account?.originalPrincipalCents ?? null);
  const [minPayment, setMinPayment] = useState<number | null>(account?.minPaymentCents ?? null);
  const [term, setTerm] = useState(account?.termMonths != null ? String(account.termMonths) : '');
  const [openedOn, setOpenedOn] = useState(account?.openedOn ?? '');
  const [notes, setNotes] = useState(account?.notes ?? '');
  const [error, setError] = useState<ApiError | null>(null);

  const type = types.find((t) => t.id === typeId);
  const k = kindOf(type);
  const rateInfo = k.isCard ? { label: 'APR', hint: 'Purchase APR on your statement' } : RATE_LABEL[type?.rateKind ?? 'none'];
  const grouped = useMemo(
    () => ACCOUNT_CATEGORIES.map((c) => ({ c, list: types.filter((t) => t.category === c) })).filter((g) => g.list.length),
    [types],
  );

  const rateNum = rate.trim() === '' ? null : Number(rate);
  const rateBad = rateNum !== null && (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 100);
  const promoNum = promoRate.trim() === '' ? null : Number(promoRate);
  const promoBad = promoNum !== null && (!Number.isFinite(promoNum) || promoNum < 0 || promoNum > 100);
  const promoIncomplete = k.isCard && (promoNum !== null) !== (promoEnds !== '');
  const feeFields = type ? feeFieldsFor(type) : [];
  const feesDone = allAnswered(feeFields, fees);
  const hint = type ? statementHint(type) : '';

  const save = useWrite(async () => {
    const common = {
      typeId, name: name.trim(), institution: institution.trim() || null, icon,
      ratePpm: rateNum === null ? null : percentToPpm(rateNum),
      contributionCents: k.isDebt ? 0 : (contrib ?? 0),
      contributionFrequency: k.isDebt ? ('none' as const) : (contrib ? freq : ('none' as const)),
      employerContributionCents: k.employer ? (employer ?? 0) : 0,
      openedOn: openedOn || null, notes: notes.trim() || null,
      creditLimitCents: k.isCard ? limit : null,
      statementDay: k.isCard ? statementDay : null,
      dueDay: k.isCard ? dueDay : null,
      promoRatePpm: k.isCard && promoNum !== null ? percentToPpm(promoNum) : null,
      promoEndsOn: k.isCard && promoEnds ? promoEnds : null,
      payoffTargetOn: k.isDebt && payoffTarget ? payoffTarget : null,
      originalPrincipalCents: k.isDebt && !k.isCard ? origPrincipal : null,
      minPaymentCents: k.isDebt ? minPayment : null,
      termMonths: k.isDebt && !k.isCard && term.trim() && Number.isInteger(Number(term)) && Number(term) > 0 ? Number(term) : null,
      annualFeeCents: feeFields.includes('annualFeeCents') ? (fees.annualFeeCents ?? null) : null,
      monthlyFeeCents: feeFields.includes('monthlyFeeCents') ? (fees.monthlyFeeCents ?? null) : null,
      lateFeeCents: feeFields.includes('lateFeeCents') ? (fees.lateFeeCents ?? null) : null,
      overdraftFeeCents: feeFields.includes('overdraftFeeCents') ? (fees.overdraftFeeCents ?? null) : null,
    };
    if (editing) return api.updateAccount(account.id, common);
    return api.createAccount({
      ...common, initialBalanceCents: balance ?? 0, initialBalanceAsOf: asOf,
      initialContributedCents: k.contributions ? putIn : null,
      initialEmployerContributedCents: k.employer ? employerPutIn : null,
    });
  });

  const submit = () => {
    setError(null);
    setTried(true);
    if (rateBad || promoBad || promoIncomplete || !feesDone) return;
    save.mutate(undefined, {
      onSuccess: (res) => {
        toast(editing ? 'Account saved' : `${res.name} added`);
        onSaved?.(res.id);
        onClose();
      },
      onError: (e) => setError(e instanceof ApiError ? e : new ApiError(0, String(e))),
    });
  };

  const balanceLabel = k.isCard ? 'Current balance' : k.isDebt ? 'Amount owed' : k.contributions ? 'Current value' : 'Current balance';
  const balanceHint = k.isCard ? "What you've spent so far" : undefined;

  return (
    <Dialog open={open} title={editing ? 'Edit account' : 'Add account'} onClose={onClose} footer={
      <>
        <button onClick={onClose}>Cancel</button>
        {tried && !feesDone && <span className="small" style={{ color: 'var(--bad)', marginRight: 'auto' }}>Fill in every fee, or choose No fee</span>}
        <button className="primary" onClick={submit} disabled={save.isPending || !name.trim() || rateBad || promoBad}>
          {save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Add account'}
        </button>
      </>
    }>
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        {error && !error.issues.length && <div className="error-box full">{error.message}</div>}
        <div className="field full">
          <span>Name</span>
          <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
          <IconPicker value={icon} fallback={defaultAccountIcon(type)} onChange={setIcon} size={44} label="Choose an icon for this account" />
          <input style={{ flex: 1 }} aria-label="Name" value={name} onChange={(e) => setName(e.target.value)}
            placeholder={k.isCard ? 'e.g. Chase Freedom' : k.isDebt ? 'e.g. SoFi student loan' : k.contributions ? 'e.g. Fidelity Roth IRA' : 'e.g. Emergency fund'}
            autoFocus maxLength={80} />
          </div>
          {error?.fieldError('name') && <span className="field-error">{error.fieldError('name')}</span>}
        </div>
        <label className="field">Type
          <select value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {grouped.map((g) => (
              <optgroup key={g.c} label={CATEGORY_LABEL[g.c]}>
                {g.list.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="field">Institution <span className="hint">Optional</span>
          <InstitutionInput type={type} value={institution} onChange={setInstitution} />
        </label>
        {hint && <div className="tip"><b>Have your statement handy.</b> {hint}</div>}

        {!editing && (
          <>
            <label className="field">{balanceLabel} {balanceHint && <span className="hint">{balanceHint}</span>}
              <MoneyInput value={balance} onChange={setBalance} />
            </label>
            <label className="field">As of {balanceHint && <span className="hint">&nbsp;</span>}
              <input type="date" value={asOf} max={todayISO()} onChange={(e) => setAsOf(e.target.value)} />
            </label>
          </>
        )}

        {/* ---- Money put in vs what it's worth (brokerage, 401(k), IRA, Roth, HSA) ---- */}
        {k.contributions && !editing && (
          <>
            <div className="form-section">
              <h3>Money put in so far</h3>
              <p>
                {k.employer
                  ? 'Your contributions and your employer’s, to date. Fidelity and most providers show these on the account’s balance or contributions page.'
                  : 'Everything you’ve deposited, minus withdrawals (your cost basis). The difference from the current value is your gain.'}
              </p>
            </div>
            <label className="field">{k.employer ? 'Your contributions' : 'Amount you’ve put in'}
              <MoneyInput value={putIn} onChange={setPutIn} />
            </label>
            {k.employer ? (
              <label className="field">Employer contributions
                <MoneyInput value={employerPutIn} onChange={setEmployerPutIn} />
              </label>
            ) : <div />}
          </>
        )}

        {/* ---- Credit cards ---- */}
        {k.isCard && (
          <>
            <div className="form-section">
              <h3>Card details</h3>
              <p>Used to show how much of your limit you're using and when to pay.</p>
            </div>
            <label className="field">Credit limit
              <MoneyInput value={limit} onChange={setLimit} />
            </label>
            <div />
            <label className="field">Statement closes on <span className="hint">Day of the month, on your statement</span>
              <select value={statementDay ?? ''} onChange={(e) => setStatementDay(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Choose a day</option>
                {DAY_OPTIONS.map((d) => <option key={d} value={d}>{ordinal(d)}</option>)}
              </select>
            </label>
            <label className="field">Payment due on <span className="hint">Day of the month</span>
              <select value={dueDay ?? ''} onChange={(e) => setDueDay(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Choose a day</option>
                {DAY_OPTIONS.map((d) => <option key={d} value={d}>{ordinal(d)}</option>)}
              </select>
            </label>
            <label className="field">Promo / intro APR (%) <span className="hint">e.g. 0 for a 0% intro offer</span>
              <input className="rate" inputMode="decimal" value={promoRate} onChange={(e) => setPromoRate(e.target.value)} placeholder="None" aria-invalid={promoBad || (tried && promoIncomplete) || undefined} />
            </label>
            <label className="field">Promo ends on <span className="hint">From your statement or offer</span>
              <input type="date" value={promoEnds} onChange={(e) => { setPromoEnds(e.target.value); if (!payoffTarget && e.target.value) setPayoffTarget(e.target.value); }} aria-invalid={(tried && promoIncomplete) || undefined} />
            </label>
            {tried && promoIncomplete && <span className="field-error full">Enter both the promo rate and the date it ends, or neither.</span>}
            <div className="tip">
              <b>Pay before the statement closes, not just by the due date.</b> Most card issuers report your <i>statement</i> balance
              to the credit bureaus, so a smaller balance on the closing date means lower reported utilization and a better score.
              Under 30% of your limit is good; under 10% is best. Paying the full statement balance by the due date avoids interest.
            </div>
          </>
        )}

        <label className="field">{rateInfo.label} (%) <span className="hint">{rateInfo.hint}</span>
          <input className="rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="0.00" aria-invalid={rateBad || undefined} />
          {rateBad && <span className="field-error">Enter a rate between 0 and 100</span>}
        </label>
        <label className="field">{k.isDebt && !k.isCard ? 'Loan started' : 'Opened'} <span className="hint">Optional</span>
          <input type="date" value={openedOn} onChange={(e) => setOpenedOn(e.target.value)} />
        </label>

        {k.isDebt && (
          <>
            <div className="form-section">
              <h3>{k.isCard ? 'Payments' : 'Loan terms'}</h3>
              <p>Used by the Loans page to compare payoff strategies. Your statement shows the minimum payment.</p>
            </div>
            <label className="field">Minimum payment <span className="hint">Per month</span>
              <MoneyInput value={minPayment} onChange={setMinPayment} />
            </label>
            <label className="field">Pay off by <span className="hint">Your target date</span>
              <input type="date" value={payoffTarget} min={todayISO()} onChange={(e) => setPayoffTarget(e.target.value)} />
            </label>
            {!k.isCard && (
              <>
                <label className="field">Original amount borrowed <span className="hint">Optional</span>
                  <MoneyInput value={origPrincipal} onChange={setOrigPrincipal} />
                </label>
                <label className="field">Term (months) <span className="hint">Optional, e.g. 120</span>
                  <input className="rate" inputMode="numeric" value={term} onChange={(e) => setTerm(e.target.value.replace(/[^0-9]/g, ''))} placeholder="—" />
                </label>
              </>
            )}
          </>
        )}

        {feeFields.length > 0 && (
          <>
            <div className="form-section">
              <h3>Fees <span className="tag warn" style={{ marginLeft: 6 }}>Required</span></h3>
              <p>Look these up on your statement or fee schedule. Enter the amount, or choose No fee if there isn't one.</p>
            </div>
            <FeeFields fields={feeFields} values={fees} onChange={setFees} showErrors={tried} />
            {feeFields.length % 2 === 1 && <div />}
          </>
        )}

        {!k.isDebt && (
          <>
            <div className="form-section">
              <h3>Recurring contributions</h3>
              <p>What you add on a schedule. Used for monthly totals and, later, projections.</p>
            </div>
            <label className="field">You add <span className="hint">Each time</span>
              <MoneyInput value={contrib} onChange={setContrib} />
            </label>
            <label className="field">How often
              <select value={freq} onChange={(e) => setFreq(e.target.value as Frequency)}>
                {FREQUENCIES.map((f) => <option key={f} value={f}>{FREQUENCY_LABEL[f]}</option>)}
              </select>
            </label>
            {k.employer && (
              <>
                <label className="field">Employer adds <span className="hint">Each time, if any</span>
                  <MoneyInput value={employer} onChange={setEmployer} />
                </label>
                <div />
              </>
            )}
          </>
        )}

        <label className="field full">Notes <span className="hint">Optional</span>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
        </label>
        {editing && (
          <p className="small muted full" style={{ margin: 0 }}>
            To change the balance{k.contributions ? ' or money put in' : ''}, use Update balance on the account page. Every entry is kept in history.
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
