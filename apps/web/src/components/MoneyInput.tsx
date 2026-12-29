import { useEffect, useState } from 'react';
import { fromCents, parseMoney, type Cents } from '@pfa/core';

const show = (c: Cents | null) =>
  c == null ? '' : fromCents(c).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Text input that accepts "$1,234.56", "1234.5" or "1963,43" and reports integer cents.
 * Formats on blur; lets the user type freely while focused.
 */
export function MoneyInput({ value, onChange, id, placeholder = '0.00', invalid, autoFocus, ariaLabel, onEnter }: {
  value: Cents | null; onChange: (c: Cents | null) => void; id?: string; placeholder?: string; invalid?: boolean;
  autoFocus?: boolean; ariaLabel?: string; onEnter?: () => void;
}) {
  const [text, setText] = useState(show(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(show(value));
  }, [value, focused]);
  const bad = text.trim() !== '' && parseMoney(text) === null;
  return (
    <input
      id={id}
      className="money"
      inputMode="decimal"
      autoComplete="off"
      placeholder={placeholder}
      value={text}
      autoFocus={autoFocus}
      aria-label={ariaLabel}
      aria-invalid={invalid || bad || undefined}
      onFocus={(e) => { setFocused(true); e.currentTarget.select(); }}
      onBlur={() => { setFocused(false); setText(show(parseMoney(text))); }}
      onChange={(e) => { setText(e.target.value); onChange(parseMoney(e.target.value)); }}
      onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }}
    />
  );
}
