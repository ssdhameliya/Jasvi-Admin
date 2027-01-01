import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ErpButton, ErpIcon, type ButtonRole } from '../ErpControls';
import { ModalFrame, type DialogSemanticTone } from './ErpModals';
import type { IconKey } from '../../../core/ui/iconRegistry';

interface DialogRequest {
  kind: 'confirm' | 'alert';
  tone: DialogSemanticTone;
  kicker: string;
  icon: IconKey;
  title: string;
  message: string;
  detail?: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmRole: ButtonRole;
  resolve: (accepted: boolean) => void;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  detail?: string;
  tone?: DialogSemanticTone;
  kicker?: string;
  icon?: IconKey;
  confirmLabel?: string;
  cancelLabel?: string;
  confirmRole?: ButtonRole;
}

export interface AlertOptions {
  title: string;
  message: string;
  detail?: string;
  okLabel?: string;
}

interface AppDialogContextValue {
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  info: (opts: AlertOptions) => Promise<void>;
  warning: (opts: AlertOptions) => Promise<void>;
  error: (opts: AlertOptions) => Promise<void>;
  success: (opts: AlertOptions) => Promise<void>;
}

const AppDialogContext = createContext<AppDialogContextValue | null>(null);

/**
 * 1:1 Web counterpart to Jasvi-Desktop AppDialogService.java.
 * Provides Promise-based semantic confirmation and alert dialogs with Enter/Escape shortcuts.
 */
export function AppDialogProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<DialogRequest | null>(null);

  const settle = useCallback((accepted: boolean) => {
    setReq((curr) => {
      curr?.resolve(accepted);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        settle(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [req, settle]);

  const confirm = useCallback((opts: ConfirmOptions) => {
    return new Promise<boolean>((resolve) => {
      const tone = opts.tone ?? 'confirmation';
      setReq({
        kind: 'confirm',
        tone,
        kicker: opts.kicker ?? (tone === 'delete' ? 'DESTRUCTIVE ACTION' : tone === 'warning' ? 'CONFIRMATION REQUIRED' : 'CONFIRM'),
        icon: opts.icon ?? (tone === 'delete' ? 'delete' : tone === 'warning' ? 'warning' : 'approve'),
        title: opts.title,
        message: opts.message,
        detail: opts.detail,
        confirmLabel: opts.confirmLabel ?? 'Confirm',
        cancelLabel: opts.cancelLabel ?? 'Cancel',
        confirmRole: opts.confirmRole ?? (tone === 'delete' ? 'delete' : 'approve'),
        resolve,
      });
    });
  }, []);

  const showAlert = useCallback((tone: DialogSemanticTone, kicker: string, icon: IconKey, opts: AlertOptions) => {
    return new Promise<void>((resolve) => {
      setReq({
        kind: 'alert',
        tone,
        kicker,
        icon,
        title: opts.title,
        message: opts.message,
        detail: opts.detail,
        confirmLabel: opts.okLabel ?? 'OK',
        cancelLabel: '',
        confirmRole: tone === 'error' ? 'delete' : tone === 'complete' ? 'save' : 'primary',
        resolve: () => resolve(),
      });
    });
  }, []);

  const info = useCallback((opts: AlertOptions) => showAlert('notification', 'INFORMATION', 'ledger', opts), [showAlert]);
  const warning = useCallback((opts: AlertOptions) => showAlert('warning', 'WARNING', 'warning', opts), [showAlert]);
  const error = useCallback((opts: AlertOptions) => showAlert('error', 'ACTION FAILED', 'warning', opts), [showAlert]);
  const success = useCallback((opts: AlertOptions) => showAlert('complete', 'COMPLETED', 'approve', opts), [showAlert]);

  return (
    <AppDialogContext.Provider value={{ confirm, info, warning, error, success }}>
      {children}
      {req ? (
        <ModalFrame
          open
          size="sm"
          tone={req.tone}
          kicker={req.kicker}
          icon={req.icon}
          title={req.title}
          onClose={() => settle(false)}
          footer={
            <>
              {req.kind === 'confirm' ? (
                <ErpButton roleVariant="ghost" onClick={() => settle(false)}>
                  {req.cancelLabel}
                </ErpButton>
              ) : null}
              <ErpButton roleVariant={req.confirmRole} onClick={() => settle(true)}>
                {req.confirmLabel}
              </ErpButton>
            </>
          }
        >
          <div className="space-y-3">
            <p className="erp-modal-message">{req.message}</p>
            {req.detail ? (
              <div className="erp-modal-detail-card">
                <ErpIcon name={req.icon} size={15} />
                <span>{req.detail}</span>
              </div>
            ) : null}
          </div>
        </ModalFrame>
      ) : null}
    </AppDialogContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAppDialog(): AppDialogContextValue {
  const ctx = useContext(AppDialogContext);
  if (!ctx) {
    throw new Error('useAppDialog must be used inside <AppDialogProvider>');
  }
  return ctx;
}
