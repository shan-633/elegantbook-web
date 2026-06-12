import { useEffect, useState } from 'react';

export interface ToastMsg {
  msg: string;
  nonce: number;
}

export function Toast({ toast }: { toast: ToastMsg | null }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const h = window.setTimeout(() => setVisible(false), 2200);
    return () => window.clearTimeout(h);
  }, [toast?.nonce]);

  if (!toast) return null;
  return (
    <div className={`toast${visible ? ' show' : ''}`} role="status" aria-live="polite">
      <span className="toast-check" aria-hidden="true">
        ✓
      </span>
      {toast.msg}
    </div>
  );
}
