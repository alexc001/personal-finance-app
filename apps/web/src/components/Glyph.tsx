import { useEffect, useRef, useState } from 'react';
import {
  ICON_CHOICES, cleanIcon, defaultAccountIcon, defaultCategoryIcon,
  type AccountCategory, type BudgetGroup,
} from '@pfa/core';

const CATEGORY_TINT: Record<AccountCategory, string> = {
  cash: 'var(--s-cash)', investment: 'var(--s-investment)', retirement: 'var(--s-retirement)', other_asset: 'var(--s-other)', debt: 'var(--s-debt)',
};
const GROUP_TINT: Record<BudgetGroup, string> = {
  fixed: 'var(--s-cash)', debt: 'var(--s-debt)', savings: 'var(--s-retirement)', investing: 'var(--s-investment)', variable: 'var(--s-other)',
};

/** A rounded tile with an emoji on a soft tint of its group's color. */
export function Glyph({ icon, tint, size = 36, title }: { icon: string; tint: string; size?: number; title?: string }) {
  return (
    <span className="glyph" title={title} aria-hidden={title ? undefined : true}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.52), borderRadius: Math.round(size * 0.3), background: `color-mix(in srgb, ${tint} 16%, transparent)` }}>
      {icon}
    </span>
  );
}

export function AccountGlyph({ account, size }: {
  account: { icon?: string | null; type?: { key: string | null; category: AccountCategory } | null }; size?: number;
}) {
  const t = account.type ?? undefined;
  return <Glyph icon={account.icon || defaultAccountIcon(t)} tint={t ? CATEGORY_TINT[t.category] : 'var(--ink-3)'} size={size} />;
}

export function categoryIcon(c: { icon?: string | null; name: string; group: BudgetGroup }) {
  return c.icon || defaultCategoryIcon(c.name, c.group);
}

export function CategoryGlyph({ category, size }: { category: { icon?: string | null; name: string; group: BudgetGroup }; size?: number }) {
  return <Glyph icon={categoryIcon(category)} tint={GROUP_TINT[category.group]} size={size} />;
}

const BADGE_COLORS = ['#2563eb', '#0f9d75', '#7c3aed', '#d97706', '#db2777', '#0891b2', '#dc2626', '#4d7c0f', '#9333ea', '#0d9488'];
const SKIP = /^(bank|of|the|and|&|by|n\.?a\.?|services|financial|credit|union|inc\.?|llc|co\.?)$/i;

/**
 * A colored monogram for a bank or lender ("WF", "C", "BA"). We deliberately don't show real logos:
 * they're trademarks and would have to be downloaded, which this offline app doesn't do.
 */
export function InstitutionBadge({ name, size = 22 }: { name: string | null | undefined; size?: number }) {
  if (!name?.trim()) return null;
  const words = name.replace(/[^\p{L}\p{N}\s&.]/gu, ' ').split(/\s+/).filter((w) => w && !SKIP.test(w));
  const letters = (words.length >= 2 ? words[0]![0]! + words[1]![0]! : (words[0] ?? name).slice(0, 1)).toUpperCase();
  let h = 0;
  for (const ch of name.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const color = BADGE_COLORS[h % BADGE_COLORS.length]!;
  return (
    <span className="inst-badge" title={name} aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * (letters.length > 1 ? 0.4 : 0.5)), background: color }}>
      {letters}
    </span>
  );
}

/** Click the icon to choose another (or type any emoji). "Default" goes back to the automatic one. */
export function IconPicker({ value, fallback, onChange, size = 40, label = 'Change icon' }: {
  value: string | null | undefined; fallback: string; onChange: (icon: string | null) => void; size?: number; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);
  const pick = (v: string | null) => { onChange(v); setOpen(false); setCustom(''); };
  return (
    <div className="icon-picker" ref={ref}>
      <button type="button" className="icon-picker-btn" onClick={() => setOpen((o) => !o)} aria-label={label} aria-expanded={open} title={label}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.52) }}>
        {value || fallback}
      </button>
      {open && (
        <div className="icon-pop" role="dialog" aria-label="Choose an icon">
          <div className="icon-grid">
            {ICON_CHOICES.map((e) => (
              <button type="button" key={e} className={e === (value || fallback) ? 'on' : ''} onClick={() => pick(e)} aria-label={`Use ${e}`}>{e}</button>
            ))}
          </div>
          <div className="icon-pop-foot">
            <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Or type/paste any emoji" maxLength={16}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const c = cleanIcon(custom); if (c) pick(c); } }} aria-label="Custom icon" />
            <button type="button" className="ghost small" onClick={() => pick(null)}>Default</button>
          </div>
        </div>
      )}
    </div>
  );
}
