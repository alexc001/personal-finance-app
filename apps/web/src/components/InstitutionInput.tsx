import { useId } from 'react';
import { institutionsFor, type AccountTypeDTO } from '@pfa/core';

/** Type or pick from popular institutions for this kind of account. */
export function InstitutionInput({ type, value, onChange, placeholder }: {
  type: AccountTypeDTO | undefined; value: string; onChange: (v: string) => void; placeholder?: string;
}) {
  const id = useId();
  const options = institutionsFor(type);
  return (
    <>
      <input list={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? 'Start typing or pick one'} maxLength={80} autoComplete="off" />
      <datalist id={id}>
        {options.map((o) => <option key={o} value={o} />)}
      </datalist>
    </>
  );
}
