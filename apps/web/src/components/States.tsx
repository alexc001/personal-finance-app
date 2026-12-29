import type { ReactNode } from 'react';

export function Loading() {
  return <div className="empty muted">Loading…</div>;
}

export function ErrorState({ error }: { error: unknown }) {
  return (
    <div className="error-box">
      Could not load data: {error instanceof Error ? error.message : String(error)}. Is the app's server running?
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card empty">
      <h2>{title}</h2>
      {children && <p style={{ margin: '0 0 16px' }}>{children}</p>}
      {action}
    </div>
  );
}
