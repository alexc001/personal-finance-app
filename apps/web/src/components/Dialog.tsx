import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

export function Dialog({ open, title, onClose, children, footer, wide }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }} style={wide ? { width: 'min(760px, calc(100% - 32px))' } : undefined}>
      {open && (
        <>
          <div className="dialog-head">
            <h2>{title}</h2>
            <button className="icon ghost" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
          </div>
          <div className="dialog-body">{children}</div>
          {footer && <div className="dialog-foot">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Delete', onConfirm, onClose, busy }: {
  open: boolean; title: string; message: ReactNode; confirmLabel?: string; onConfirm: () => void; onClose: () => void; busy?: boolean;
}) {
  return (
    <Dialog open={open} title={title} onClose={onClose} footer={
      <>
        <button onClick={onClose}>Cancel</button>
        <button className="danger solid" onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
      </>
    }>
      <div style={{ color: 'var(--ink-2)' }}>{message}</div>
    </Dialog>
  );
}
