import { useState, type FormEvent } from 'react';
import { ErpButton, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpApiError } from '../../core/api/errorMapper';
import { apiRequest } from '../../core/api/httpClient';

interface CaptchaDto {
  challengeId: string;
  question?: string;
  imageBase64?: string;
}

interface OtpChallengeDto {
  challengeId?: string;
  maskedDestination?: string;
  message?: string;
}

export function PasswordResetFlow({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState<'request' | 'complete'>('request');
  const [captcha, setCaptcha] = useState<CaptchaDto | null>(null);
  const [identity, setIdentity] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');
  const [totp, setTotp] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCaptcha = async () => {
    setErr(null);
    try {
      const res = await apiRequest<CaptchaDto>('/api/auth/password-reset/captcha');
      setCaptcha(res.data);
    } catch (e) {
      setErr(e instanceof ErpApiError ? e.message : 'Unable to load captcha.');
    }
  };

  const requestOtp = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const res = await apiRequest<OtpChallengeDto>('/api/auth/password-reset/request', {
        method: 'POST',
        body: { identity: identity.trim(), captchaChallengeId: captcha?.challengeId, captchaAnswer: captchaAnswer.trim() },
      });
      setChallengeId(res.data.challengeId ?? '');
      setMsg(res.data.message ?? 'OTP sent to your registered email.');
      setStep('complete');
    } catch (e2) {
      setErr(e2 instanceof ErpApiError ? e2.message : 'Reset request failed.');
    } finally {
      setBusy(false);
    }
  };

  const completeReset = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await apiRequest('/api/auth/password-reset/complete', {
        method: 'POST',
        body: { challengeId, otp: otp.trim(), totp: totp.trim(), password },
      });
      setMsg('Password updated cleanly. Return to Sign In.');
    } catch (e2) {
      setErr(e2 instanceof ErpApiError ? e2.message : 'Unable to complete password reset.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold m-0">Reset Password</h2>
        <StatusBadge status={step === 'request' ? 'STEP 1' : 'STEP 2'} tone="primary" />
      </div>
      {err ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">{err}</div> : null}
      {msg ? <div className="erp-card p-3 erp-tone-success text-xs font-semibold">{msg}</div> : null}

      {step === 'request' ? (
        <form className="space-y-3" onSubmit={requestOtp}>
          <FormField label="Username, Email, or Phone" icon="customer" required htmlFor="pr-id">
            <ErpInput id="pr-id" value={identity} onChange={(e) => setIdentity(e.target.value)} />
          </FormField>
          {captcha ? (
            <FormField label={`Captcha: ${captcha.question ?? 'Solve challenge'}`} icon="security" required htmlFor="pr-cap">
              <ErpInput id="pr-cap" value={captchaAnswer} onChange={(e) => setCaptchaAnswer(e.target.value)} />
            </FormField>
          ) : (
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void loadCaptcha()}>Load Captcha</ErpButton>
          )}
          <ErpButton type="submit" roleVariant="primary" className="w-full" disabled={busy || !captcha}>Send Reset OTP</ErpButton>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={completeReset}>
          <FormField label="Email OTP" icon="email" required htmlFor="pr-otp">
            <ErpInput id="pr-otp" value={otp} onChange={(e) => setOtp(e.target.value)} />
          </FormField>
          <FormField label="Authenticator Code (if MFA enabled)" icon="security" htmlFor="pr-totp">
            <ErpInput id="pr-totp" value={totp} onChange={(e) => setTotp(e.target.value)} />
          </FormField>
          <FormField label="New Password" icon="lock" required htmlFor="pr-pwd">
            <ErpInput id="pr-pwd" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </FormField>
          <ErpButton type="submit" roleVariant="save" className="w-full" disabled={busy}>Complete Reset</ErpButton>
        </form>
      )}
      <ErpButton roleVariant="ghost" size="sm" onClick={onBack}>Back to Sign In</ErpButton>
    </div>
  );
}

export function RegistrationFlow({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [captcha, setCaptcha] = useState<CaptchaDto | null>(null);
  const [form, setForm] = useState({ username: '', fullName: '', email: '', phone: '', password: '', captchaAnswer: '', challengeId: '', otp: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCaptcha = async () => {
    setErr(null);
    try {
      const res = await apiRequest<CaptchaDto>('/api/auth/registration/captcha');
      setCaptcha(res.data);
    } catch (e) {
      setErr(e instanceof ErpApiError ? e.message : 'Unable to load captcha.');
    }
  };

  const submitRequest = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      const res = await apiRequest<OtpChallengeDto>('/api/auth/registration/request', {
        method: 'POST',
        body: {
          username: form.username.trim(),
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          role: 'USER',
          mfaEnabled: true,
          captchaChallengeId: captcha?.challengeId,
          captchaAnswer: form.captchaAnswer.trim(),
        },
      });
      setForm((p) => ({ ...p, challengeId: res.data.challengeId ?? '' }));
      setMsg(res.data.message ?? 'Email OTP sent. Verify to complete registration.');
      setStep('verify');
    } catch (e2) {
      setErr(e2 instanceof ErpApiError ? e2.message : 'Registration request failed.');
    } finally {
      setBusy(false);
    }
  };

  const verifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await apiRequest('/api/auth/registration/email/verify', {
        method: 'POST',
        body: {
          challengeId: form.challengeId,
          otp: form.otp.trim(),
          username: form.username.trim(),
          password: form.password,
          fullName: form.fullName.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          role: 'USER',
          mfaEnabled: true,
        },
      });
      setMsg('Registration submitted! Pending Admin approval.');
    } catch (e2) {
      setErr(e2 instanceof ErpApiError ? e2.message : 'Email OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold m-0">Request Access</h2>
        <StatusBadge status={step === 'request' ? 'STEP 1' : 'STEP 2'} tone="indigo" />
      </div>
      {err ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">{err}</div> : null}
      {msg ? <div className="erp-card p-3 erp-tone-success text-xs font-semibold">{msg}</div> : null}

      {step === 'request' ? (
        <form className="space-y-2.5" onSubmit={submitRequest}>
          <FormField label="Username" icon="customer" required htmlFor="rg-user">
            <ErpInput id="rg-user" value={form.username} onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))} />
          </FormField>
          <FormField label="Full Name" icon="edit" required htmlFor="rg-name">
            <ErpInput id="rg-name" value={form.fullName} onChange={(e) => setForm((p) => ({ ...p, fullName: e.target.value }))} />
          </FormField>
          <FormField label="Email" icon="email" required htmlFor="rg-email">
            <ErpInput id="rg-email" type="email" value={form.email} onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))} />
          </FormField>
          <FormField label="Phone" icon="phone" required htmlFor="rg-phone">
            <ErpInput id="rg-phone" value={form.phone} onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))} />
          </FormField>
          <FormField label="Password" icon="lock" required htmlFor="rg-pwd">
            <ErpInput id="rg-pwd" type="password" value={form.password} onChange={(e) => setForm((p) => ({ ...p, password: e.target.value }))} />
          </FormField>
          {captcha ? (
            <FormField label={`Captcha: ${captcha.question ?? 'Solve challenge'}`} icon="security" required htmlFor="rg-cap">
              <ErpInput id="rg-cap" value={form.captchaAnswer} onChange={(e) => setForm((p) => ({ ...p, captchaAnswer: e.target.value }))} />
            </FormField>
          ) : (
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void loadCaptcha()}>Load Captcha</ErpButton>
          )}
          <ErpButton type="submit" roleVariant="primary" className="w-full" disabled={busy || !captcha}>Request Email OTP</ErpButton>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={verifyEmail}>
          <FormField label="Email OTP" icon="email" required htmlFor="rg-otp">
            <ErpInput id="rg-otp" value={form.otp} onChange={(e) => setForm((p) => ({ ...p, otp: e.target.value }))} />
          </FormField>
          <ErpButton type="submit" roleVariant="approve" className="w-full" disabled={busy}>Verify & Submit Request</ErpButton>
        </form>
      )}
      <ErpButton roleVariant="ghost" size="sm" onClick={onBack}>Back to Sign In</ErpButton>
    </div>
  );
}

export function SetupWizardFlow({ onDone }: { onDone: () => void }) {
  const [form, setForm] = useState({
    companyName: '', phone: '', companyEmail: '', gstin: '', address: '',
    adminName: '', adminUsername: '', adminEmail: '', adminPassword: '', adminPhone: '',
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await apiRequest('/api/setup/bootstrap', { method: 'POST', body: form });
      onDone();
    } catch (e2) {
      setErr(e2 instanceof ErpApiError ? e2.message : 'Bootstrap setup failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-2.5" onSubmit={submit}>
      <h2 className="text-xl font-bold m-0">First-Time Setup Wizard</h2>
      {err ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">{err}</div> : null}
      <FormField label="Company Name" icon="company" required htmlFor="st-co"><ErpInput id="st-co" value={form.companyName} onChange={(e) => setForm((p) => ({ ...p, companyName: e.target.value }))} /></FormField>
      <FormField label="Admin Username" icon="customer" required htmlFor="st-u"><ErpInput id="st-u" value={form.adminUsername} onChange={(e) => setForm((p) => ({ ...p, adminUsername: e.target.value }))} /></FormField>
      <FormField label="Admin Email" icon="email" required htmlFor="st-e"><ErpInput id="st-e" type="email" value={form.adminEmail} onChange={(e) => setForm((p) => ({ ...p, adminEmail: e.target.value }))} /></FormField>
      <FormField label="Admin Phone" icon="phone" required htmlFor="st-ph"><ErpInput id="st-ph" value={form.adminPhone} onChange={(e) => setForm((p) => ({ ...p, adminPhone: e.target.value }))} /></FormField>
      <FormField label="Admin Password" icon="lock" required htmlFor="st-pw"><ErpInput id="st-pw" type="password" value={form.adminPassword} onChange={(e) => setForm((p) => ({ ...p, adminPassword: e.target.value }))} /></FormField>
      <ErpButton type="submit" roleVariant="save" className="w-full" disabled={busy}>Initialize ERP</ErpButton>
    </form>
  );
}
