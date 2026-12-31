import { useState, type FormEvent } from 'react';
import { ErpButton, ErpInput, FormField } from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { ErpApiError } from '../../core/api/errorMapper';
import { completeLoginMfa, loginWithPassword, setStoredToken } from '../../core/auth/authApi';

/**
 * Non-destructive in-place 401 re-authentication modal.
 * Keeps open workspace tabs and unsaved form data intact, with MFA OTP support.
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
  const [mfaChallengeId, setMfaChallengeId] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = mfaChallengeId
        ? await completeLoginMfa(mfaChallengeId, otp)
        : await loginWithPassword(username, password);
      if (res.mfaRequired && res.challengeId) {
        setMfaChallengeId(res.challengeId);
        return;
      }
      if (res.success && res.accessToken) {
        setStoredToken(res.accessToken);
        setPassword('');
        setOtp('');
        setMfaChallengeId(null);
        onSuccess(res.accessToken);
        return;
      }
      setError(res.message ?? 'Re-authentication failed. Sign in again.');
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
        {!mfaChallengeId ? (
          <FormField label="Password" icon="lock" required htmlFor="reauth-pass">
            <ErpInput
              id="reauth-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password to continue"
            />
          </FormField>
        ) : (
          <FormField label="6-Digit Authenticator Code" icon="security" required htmlFor="reauth-otp">
            <ErpInput
              id="reauth-otp"
              inputMode="numeric"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              placeholder="123456"
            />
          </FormField>
        )}
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="primary" icon="key" disabled={busy}>
            {busy ? 'Unlocking…' : mfaChallengeId ? 'Verify MFA' : 'Resume Session'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}
