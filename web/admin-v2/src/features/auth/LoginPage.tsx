import { useState, type FormEvent } from 'react';
import { ErpButton, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { AuthFullScreenTemplate } from '../../components/templates/PageTemplates';
import { ErpApiError } from '../../core/api/errorMapper';
import {
  completeLoginMfa,
  loginWithPassword,
  resendLoginMfa,
  setStoredToken,
  type LoginUserPayload,
} from '../../core/auth/authApi';
import { PasswordResetFlow, RegistrationFlow, SetupWizardFlow } from './AuthFlows';

export function LoginPage({
  onAuthenticated,
  onOpenUiKit,
}: {
  onAuthenticated: (token: string, user?: LoginUserPayload | null) => Promise<void> | void;
  onOpenUiKit: () => void;
}) {
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [mfaChallengeId, setMfaChallengeId] = useState<string | null>(null);
  const [maskedDest, setMaskedDest] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [authView, setAuthView] = useState<'login' | 'reset' | 'register' | 'setup'>('login');

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!identity.trim() || !password) {
      setError('Enter your username, email, or phone number and password.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await loginWithPassword(identity, password);
      if (res.mfaRequired && res.challengeId) {
        setMfaChallengeId(res.challengeId);
        setMaskedDest(res.maskedDestination ?? null);
        setInfo(res.message ?? 'Enter your MFA verification code to continue.');
        return;
      }
      if (res.pendingRegistrationStatus) {
        setError(`Account status: ${res.pendingRegistrationStatus}. ${res.pendingRegistrationRejectionReason ?? res.message ?? ''}`.trim());
        return;
      }
      if (res.success && res.accessToken) {
        setStoredToken(res.accessToken);
        await onAuthenticated(res.accessToken, res.user);
        return;
      }
      setError(res.message ?? 'Authentication failed. Check your credentials.');
    } catch (err) {
      setError(err instanceof ErpApiError ? err.message : 'Unable to reach local backend server. Verify port proxy and server status.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfa = async (e: FormEvent) => {
    e.preventDefault();
    if (!mfaChallengeId || !otp.trim()) {
      setError('Enter the verification code.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await completeLoginMfa(mfaChallengeId, otp);
      if (res.success && res.accessToken) {
        setStoredToken(res.accessToken);
        await onAuthenticated(res.accessToken, res.user);
        return;
      }
      setError(res.message ?? 'Invalid or expired verification code.');
    } catch (err) {
      setError(err instanceof ErpApiError ? err.message : 'MFA verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!mfaChallengeId) return;
    setError(null);
    try {
      const res = await resendLoginMfa(mfaChallengeId);
      setInfo(res.message ?? 'Verification code re-sent.');
    } catch (err) {
      setError(err instanceof ErpApiError ? err.message : 'Unable to resend code.');
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-4xl">
        <AuthFullScreenTemplate
          brandPanel={
            <div className="flex flex-col justify-between h-full gap-8">
              <div className="space-y-4">
                <StatusBadge status="JASVI ERP v12.0.24" tone="primary" icon="security" />
                <h1 className="text-3xl font-extrabold m-0">Jasvi-Admin v2</h1>
                <p className="text-sm opacity-80 m-0">
                  Enterprise Web Admin Portal wired directly to your live Spring Boot backend via same-origin /api/* proxy. Zero mock data.
                </p>
              </div>
              <div className="space-y-3">
                <div className="text-xs opacity-70">
                  Local proxy target: Vite /api/* → VITE_API_PROXY_TARGET (default 127.0.0.1:8080)
                </div>
                <ErpButton roleVariant="secondary" size="sm" icon="layers" onClick={onOpenUiKit}>
                  Open /dev/ui-kit Sandbox
                </ErpButton>
              </div>
            </div>
          }
          formPanel={
            <div className="w-full max-w-sm mx-auto space-y-5">
              {authView === 'reset' ? (
                <PasswordResetFlow onBack={() => setAuthView('login')} />
              ) : authView === 'register' ? (
                <RegistrationFlow onBack={() => setAuthView('login')} />
              ) : authView === 'setup' ? (
                <SetupWizardFlow onDone={() => setAuthView('login')} />
              ) : (
                <>
              <div>
                <h2 className="text-xl font-bold m-0">{mfaChallengeId ? 'MFA Verification' : 'Sign In'}</h2>
                <p className="text-xs erp-fg-neutral mt-1 mb-0">
                  {mfaChallengeId
                    ? `Enter the code sent to ${maskedDest ?? 'your authenticator / email'}.`
                    : 'Use your real Jasvi ERP username, email, or mobile phone number.'}
                </p>
              </div>

              {error ? (
                <div className="erp-card p-3 erp-tone-danger text-xs font-semibold" role="alert">
                  {error}
                </div>
              ) : null}
              {info ? (
                <div className="erp-card p-3 erp-tone-info text-xs font-semibold" role="status">
                  {info}
                </div>
              ) : null}

              {!mfaChallengeId ? (
                <form className="space-y-4" onSubmit={handleLogin}>
                  <FormField label="Username, Email, or Phone" icon="customer" required htmlFor="auth-identity">
                    <ErpInput
                      id="auth-identity"
                      autoComplete="username"
                      value={identity}
                      onChange={(e) => setIdentity(e.target.value)}
                      placeholder="admin@jasviindustries.in"
                    />
                  </FormField>
                  <FormField label="Password" icon="lock" required htmlFor="auth-password">
                    <ErpInput
                      id="auth-password"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter password"
                    />
                  </FormField>
                  <ErpButton type="submit" roleVariant="primary" size="lg" icon="key" className="w-full" disabled={submitting}>
                    {submitting ? 'Signing in...' : 'Sign In'}
                  </ErpButton>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <ErpButton roleVariant="ghost" size="sm" onClick={() => setAuthView('reset')}>Forgot Password?</ErpButton>
                    <ErpButton roleVariant="ghost" size="sm" onClick={() => setAuthView('register')}>Request Access</ErpButton>
                    <ErpButton roleVariant="ghost" size="sm" onClick={() => setAuthView('setup')}>Setup Wizard</ErpButton>
                  </div>
                </form>
              ) : (
                <form className="space-y-4" onSubmit={handleMfa}>
                  <FormField label="6-Digit Verification Code" icon="security" required htmlFor="auth-otp">
                    <ErpInput
                      id="auth-otp"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value)}
                      placeholder="123456"
                    />
                  </FormField>
                  <ErpButton type="submit" roleVariant="approve" size="lg" icon="approve" className="w-full" disabled={submitting}>
                    {submitting ? 'Verifying...' : 'Verify & Continue'}
                  </ErpButton>
                  <div className="flex items-center justify-between gap-2">
                    <ErpButton roleVariant="ghost" size="sm" onClick={handleResend}>
                      Resend Code
                    </ErpButton>
                    <ErpButton roleVariant="ghost" size="sm" onClick={() => { setMfaChallengeId(null); setOtp(''); setError(null); }}>
                      Back to Login
                    </ErpButton>
                  </div>
                </form>
              )}
                </>
              )}
            </div>
          }
        />
      </div>
    </div>
  );
}
