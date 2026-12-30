import { useState, type FormEvent } from 'react';
import { ErpButton, ErpInput, FormField } from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { ErpApiError } from '../../core/api/errorMapper';
import { loginWithPassword, setStoredToken } from '../../core/auth/authApi';

/**
 * Non-destructive in-place 401 re-authentication modal.
 * Keeps open workspace tabs and unsaved form data intact.
 */
export function ReauthModal({
  open,
  username,
  onSuccess,
  onClose,
}: {
  open: boolean;
  username: string;
  onSuccess: (token: string) => void;
  onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await loginWithPassword(username, password);
      if (res.success && res.accessToken) {
        setStoredToken(res.accessToken);
        setPassword('');
        onSuccess(res.accessToken);
        return;
      }
      setError(res.message ?? 'Re-authentication required MFA or failed. Sign in again.');
    } catch (err) {
      setError(err instanceof ErpApiError ? err.message : 'Unable to re-authenticate.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame
      open={open}
      title="Session Expired — Re-Authenticate"
      subtitle="Your unsaved changes are preserved in this tab."
      icon="security"
      onClose={onClose}
    >
      <form className="space-y-4" onSubmit={submit}>
        {error ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">{error}</div> : null}
        <FormField label="Account" icon="customer" htmlFor="reauth-user">
          <ErpInput id="reauth-user" value={username} disabled />
        </FormField>
        <FormField label="Password" icon="lock" required htmlFor="reauth-pass">
          <ErpInput
            id="reauth-pass"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter password to continue"
          />
        </FormField>
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="primary" icon="key" disabled={busy}>
            {busy ? 'Unlocking...' : 'Resume Session'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}
