import { FEE_INFO, type FeeField } from '@pfa/core';
import { MoneyInput } from './MoneyInput';

export type FeeValues = Partial<Record<FeeField, number | null>>;

/**
 * Every fee must be answered: an amount, or "No fee". Nothing is assumed to be free,
 * because the point is to make you look at the statement once.
 */
export function FeeFields({ fields, values, onChange, showErrors }: {
  fields: FeeField[]; values: FeeValues; onChange: (v: FeeValues) => void; showErrors?: boolean;
}) {
  return (
    <>
      {fields.map((f) => {
        const v = values[f];
        const missing = v == null;
        return (
          <label key={f} className="field">
            <span className="row" style={{ justifyContent: 'space-between', gap: 6 }}>
              <span>{FEE_INFO[f].label} <span className="hint">{FEE_INFO[f].hint}</span></span>
            </span>
            <span className="row" style={{ flexWrap: 'nowrap', gap: 6 }}>
              <MoneyInput value={v ?? null} onChange={(c) => onChange({ ...values, [f]: c })} placeholder="Required" invalid={showErrors && missing} />
              <button type="button" className={v === 0 ? 'primary' : ''} style={{ whiteSpace: 'nowrap' }}
                onClick={() => onChange({ ...values, [f]: 0 })} aria-pressed={v === 0}>
                No fee
              </button>
            </span>
            {showErrors && missing && <span className="field-error">Check your statement and enter the fee, or choose No fee</span>}
          </label>
        );
      })}
    </>
  );
}

export const allAnswered = (fields: FeeField[], values: FeeValues) => fields.every((f) => values[f] != null);
