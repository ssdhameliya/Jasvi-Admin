import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { getIconEntry, type SemanticTone } from '../../core/ui/iconRegistry';

export interface ToastMessage {
  id: string;
  title: string;
  body?: string;
  tone: SemanticTone;
}

interface ToastContextValue {
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const remove = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastMessage, 'id'>) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-4), { ...toast, id }]);
      window.setTimeout(() => remove(id), 4200);
    },
    [remove]
  );

  const value = useMemo(() => ({ pushToast }), [pushToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="erp-toast-stack" aria-live="polite">
        {toasts.map((t) => {
          const iconKey =
            t.tone === 'success' ? 'approve' : t.tone === 'danger' ? 'reject' : t.tone === 'warning' ? 'warning' : 'notification';
          const Icon = getIconEntry(iconKey).icon;
          return (
            <div key={t.id} className="erp-toast" style={{ borderLeft: `4px solid var(--tone-${t.tone})` }}>
              <Icon size={16} className={`erp-fg-${t.tone}`} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{t.title}</div>
                {t.body ? <div style={{ color: 'var(--text-secondary)', marginTop: '0.15rem' }}>{t.body}</div> : null}
              </div>
              <button type="button" className="erp-chip-close" aria-label="Dismiss notification" onClick={() => remove(t.id)}>
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
