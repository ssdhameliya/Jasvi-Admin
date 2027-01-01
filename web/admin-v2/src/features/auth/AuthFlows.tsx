import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ErpButton, ErpIcon, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { ErpApiError } from '../../core/api/errorMapper';
import {
  clearPendingRegistrationReceipt,
  completePasswordReset,
  completeRegistrationMfa,
  fetchAuthCaptcha,
  fetchRegistrationRoles,
  fetchRegistrationStatus,
  loadPendingRegistrationReceipt,
  requestPasswordResetOtp,
  requestRegistrationOtp,
  resolveRegistrationCompany,
  savePendingRegistrationReceipt,
  verifyRegistrationEmail,
  type CaptchaResponseDto,
  type RegistrationMfaSetupDto,
  type RegistrationReceipt,
  type RoleOptionDto,
} from '../../core/auth/authApi';
import { formatBusinessDateTime } from '../../core/clock/businessClock';
import { QrCodePreview } from './AuthShell';

const EMAIL_RE = /^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+$/;

function CaptchaBox({ captcha }: { captcha: CaptchaResponseDto | null }) {
  if (captcha?.imageBase64) {
    const src = captcha.imageBase64.startsWith('data:')
      ? captcha.imageBase64
      : `data:image/png;base64,${captcha.imageBase64}`;
    return (
      <div className="auth-captcha-box">
        <img src={src} alt="Security verification code" className="auth-captcha-img" />
      </div>
    );
  }
  return (
    <div className="auth-captcha-box">
      <span className="auth-captcha-text">{captcha?.question || '------'}</span>
    </div>
  );
}

export function PasswordResetFlow({
  onBack,
  onResetComplete,
  onLockout,
}: {
  onBack: () => void;
  onResetComplete?: (identity: string) => void;
  onLockout?: (identity: string, message: string, ticketId?: string | null, token?: string | null) => void;
}) {
  const [identity, setIdentity] = useState('');
  const [captcha, setCaptcha] = useState<CaptchaResponseDto | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [totpRequired, setTotpRequired] = useState(false);
  const [otp, setOtp] = useState('');
  const [totp, setTotp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCaptcha = useCallback(async () => {
    try {
      const data = await fetchAuthCaptcha('password-reset');
      setCaptcha(data);
      setCaptchaAnswer('');
    } catch (e) {
      setErr(e instanceof ErpApiError ? e.message : 'Unable to load security verification code.');
    }
  }, []);

  useEffect(() => {
    void loadCaptcha();
  }, [loadCaptcha]);

  const sendOtp = async () => {
    setErr(null);
    setMsg(null);
    if (!identity.trim()) {
      setErr('Email, username or mobile is required.');
      return;
    }
    if (!captcha || !captchaAnswer.trim()) {
      setErr('Security verification code is required.');
      return;
    }
    setBusy(true);
    try {
      const ch = await requestPasswordResetOtp(identity, captcha.challengeId, captchaAnswer);
      const needsTotp = Boolean(ch.totpRequired);
      setChallengeId(ch.challengeId ?? null);
      setTotpRequired(needsTotp);
      setTotp('');
      const baseMsg = (ch.message ?? 'Reset code sent').trim().replace(/\.$/, '');
      setMsg(
        needsTotp
          ? `${baseMsg}. Authenticator MFA is active — enter both the email OTP and your 6-digit authenticator code.`
          : `${baseMsg}. Authenticator code is not required for this account — complete reset using your email OTP.`
      );
    } catch (e) {
      setChallengeId(null);
      setTotpRequired(false);
      void loadCaptcha();
      setErr(e instanceof ErpApiError ? e.message : 'Unable to send reset code.');
    } finally {
      setBusy(false);
    }
  };

  const completeReset = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!challengeId) {
      setErr('Send a password reset code first.');
      return;
    }
    if (!otp.trim()) {
      setErr('Reset verification code is required.');
      return;
    }
    if (totpRequired && !totp.trim()) {
      setErr('Authenticator code is required.');
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setErr('Use 8+ characters with a letter and number.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErr('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await completePasswordReset(challengeId, otp, totpRequired ? totp : '', newPassword);
      setMsg('Password updated successfully. Sign in with your new password.');
      setChallengeId(null);
      if (onResetComplete) onResetComplete(identity.trim());
    } catch (e) {
      const detail = e instanceof ErpApiError ? e.message : 'Unable to update password.';
      const lower = detail.toLowerCase();
      if (lower.includes('permanently locked') || lower.includes('has been locked')) {
        const ticketId = e instanceof ErpApiError ? e.outcome.incidentTicketId ?? null : null;
        const token = e instanceof ErpApiError ? e.outcome.lockStatusToken ?? null : null;
        if (onLockout) onLockout(identity.trim(), detail, ticketId, token);
        return;
      }
      setErr(detail);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={completeReset}>
      <div className="text-center space-y-1">
        <div className="auth-eyebrow">Reset your password</div>
        <p className="auth-description">
          Password reset is permitted once per day. If this account is currently locked, any incorrect verification attempt will permanently lock your ID. Only an Administrator (or Super Admin for Admin accounts) can unlock a permanently locked account.
        </p>
      </div>

      {err ? <div className="erp-card p-2.5 erp-tone-danger text-xs font-semibold" role="alert">{err}</div> : null}
      {msg ? <div className="erp-card p-2.5 erp-tone-success text-xs font-semibold" role="status">{msg}</div> : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FormField label="Email, username or mobile" icon="customer" required htmlFor="pr-id">
          <ErpInput
            id="pr-id"
            value={identity}
            onChange={(e) => {
              setIdentity(e.target.value);
              setChallengeId(null);
              setTotpRequired(false);
            }}
            placeholder="Email, username or mobile"
          />
        </FormField>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="erp-field-label">
              <ErpIcon name="security" size={13} tone="warning" />
              <span>Security Verification <span className="erp-fg-danger">*</span></span>
            </span>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void loadCaptcha()}>
              Refresh
            </ErpButton>
          </div>
          <div className="flex items-center gap-2">
            <CaptchaBox captcha={captcha} />
            <ErpInput
              id="pr-cap"
              value={captchaAnswer}
              onChange={(e) => setCaptchaAnswer(e.target.value)}
              placeholder="Security code"
            />
          </div>
        </div>
      </div>

      <ErpButton roleVariant="secondary" className="w-full auth-btn-sky" icon="email" disabled={busy} onClick={() => void sendOtp()}>
        SEND RESET CODE
      </ErpButton>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <FormField label="Reset verification code" icon="email" required htmlFor="pr-otp">
          <ErpInput
            id="pr-otp"
            value={otp}
            disabled={!challengeId}
            onChange={(e) => setOtp(e.target.value)}
            placeholder="6-digit verification code"
          />
        </FormField>
        <FormField label="Authenticator code (if active)" icon="security" required={totpRequired} htmlFor="pr-totp">
          <ErpInput
            id="pr-totp"
            value={totp}
            disabled={!challengeId || !totpRequired}
            onChange={(e) => setTotp(e.target.value)}
            placeholder={
              !challengeId
                ? 'Enabled automatically if MFA is active'
                : totpRequired
                  ? 'Enter 6-digit authenticator code'
                  : 'Not required — reset via Email OTP'
            }
          />
        </FormField>
        <FormField label="New password" icon="lock" required htmlFor="pr-new">
          <ErpInput
            id="pr-new"
            type="password"
            disabled={!challengeId}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="8+ chars, letter and number"
          />
        </FormField>
        <FormField label="Confirm new password" icon="lock" required htmlFor="pr-conf">
          <ErpInput
            id="pr-conf"
            type="password"
            disabled={!challengeId}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat new password"
          />
        </FormField>
      </div>

      <div className="flex items-center gap-3 pt-1">
        <ErpButton roleVariant="secondary" className="flex-1" onClick={onBack}>
          Back to Login
        </ErpButton>
        <ErpButton type="submit" roleVariant="primary" className="flex-1" icon="save" disabled={busy || !challengeId}>
          RESET PASSWORD
        </ErpButton>
      </div>
    </form>
  );
}

export function RegistrationFlow({
  initialReceipt,
  onBack,
  onApprovedProceed,
}: {
  initialReceipt?: RegistrationReceipt | null;
  onBack: () => void;
  onApprovedProceed?: (username: string) => void;
}) {
  const [role, setRole] = useState<RoleOptionDto | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [companyCode, setCompanyCode] = useState('');
  const [resolvedCompanyCode, setResolvedCompanyCode] = useState('');
  const [resolvedCompanyName, setResolvedCompanyName] = useState('');
  const [companyCodeRequired, setCompanyCodeRequired] = useState(false);
  const [companyBadge, setCompanyBadge] = useState<{ text: string; tone: 'success' | 'danger' | 'info' } | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');

  const [captcha, setCaptcha] = useState<CaptchaResponseDto | null>(null);
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [otpChallengeId, setOtpChallengeId] = useState<string | null>(null);
  const [emailOtp, setEmailOtp] = useState('');
  const [mfaSetup, setMfaSetup] = useState<RegistrationMfaSetupDto | null>(null);
  const [mfaModalOpen, setMfaModalOpen] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [totpErr, setTotpErr] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [savedReceipt, setSavedReceipt] = useState<RegistrationReceipt | null>(() => loadPendingRegistrationReceipt());
  const [trackerReceipt, setTrackerReceipt] = useState<RegistrationReceipt | null>(initialReceipt ?? null);
  const [trackerMeta, setTrackerMeta] = useState<{ companyName?: string; companyCode?: string; notifiedAdmins?: string; assignedRole?: string; mfaRequirement?: string }>({});

  const loadCaptcha = useCallback(async () => {
    try {
      const c = await fetchAuthCaptcha('registration');
      setCaptcha(c);
      setCaptchaAnswer('');
    } catch (e) {
      setErr(e instanceof ErpApiError ? e.message : 'Unable to load CAPTCHA.');
    }
  }, []);

  useEffect(() => {
    void loadCaptcha();
    void fetchRegistrationRoles()
      .then((roles) => {
        const first = roles[0] ?? null;
        setRole(first);
        if (!first) setErr('Self-registration role is not configured. Ask an Administrator to configure it.');
      })
      .catch((e) => setErr(e instanceof ErpApiError ? e.message : 'Unable to load registration role.'));

    void resolveRegistrationCompany()
      .then((resp) => {
        setCompanyCodeRequired(Boolean(resp.codeRequired));
        if (!resp.codeRequired && resp.found) {
          const code = (resp.companyCode ?? '').trim();
          const name = (resp.companyName ?? '').trim();
          setResolvedCompanyCode(code);
          setResolvedCompanyName(name);
          setCompanyCode(code || name);
          setCompanyBadge({ text: `✓ Company: ${name}${code ? ` (${code})` : ''}`, tone: 'success' });
        } else if (resp.message) {
          setCompanyBadge({ text: resp.message, tone: 'info' });
        }
      })
      .catch(() => {
        // Keep editable so user can verify manually
      });
  }, [loadCaptcha]);

  // Live poll registration approval status every 10 seconds while in tracker view
  const pollStatus = useCallback(async (manual = false) => {
    if (!trackerReceipt || trackerReceipt.registrationId <= 0 || !trackerReceipt.statusToken) return;
    if (manual) setMsg('Checking with server for latest Administrator decision…');
    try {
      const resp = await fetchRegistrationStatus(trackerReceipt.registrationId, trackerReceipt.statusToken);
      if (!resp.found) return;
      const nextStatus = (resp.status || 'PENDING_ADMIN_APPROVAL').toUpperCase();
      const updated: RegistrationReceipt = {
        ...trackerReceipt,
        status: nextStatus,
        username: resp.username || trackerReceipt.username,
        fullName: resp.fullName || trackerReceipt.fullName,
        requestedRole: resp.assignedRole || resp.requestedRole || trackerReceipt.requestedRole,
        rejectionReason: resp.rejectionReason ?? '',
        submittedAt: resp.submittedAt || trackerReceipt.submittedAt,
        reviewedAt: resp.reviewedAt ?? '',
        adminAlertsDispatched: Boolean(resp.adminAlertsDispatched),
      };
      setTrackerReceipt(updated);
      setTrackerMeta({
        companyName: resp.companyName,
        companyCode: resp.companyCode,
        notifiedAdmins: resp.notifiedAdmins,
        assignedRole: resp.assignedRole,
        mfaRequirement: resp.mfaRequirement,
      });
      savePendingRegistrationReceipt(updated);
      setSavedReceipt(updated);
    } catch {
      if (manual) setErr('Unable to reach server; waiting to retry…');
    }
  }, [trackerReceipt]);

  useEffect(() => {
    if (!trackerReceipt) return;
    const status = trackerReceipt.status.toUpperCase();
    if (status === 'APPROVED' || status === 'REJECTED' || status === 'EXPIRED') return;
    const timer = window.setInterval(() => {
      void pollStatus(false);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [trackerReceipt, pollStatus]);

  const handleVerifyCompany = async () => {
    setErr(null);
    const code = companyCode.trim();
    if (!code) {
      setErr('Enter a Company Code to verify.');
      return;
    }
    setBusy(true);
    try {
      const resp = await resolveRegistrationCompany(code);
      if (resp.found) {
        const cleanCode = (resp.companyCode ?? code).toUpperCase();
        const cleanName = (resp.companyName ?? '').trim();
        setResolvedCompanyCode(cleanCode);
        setResolvedCompanyName(cleanName);
        setCompanyCode(cleanCode);
        const isLocal = (resp.deploymentMode ?? '').toUpperCase() === 'LOCAL';
        setCompanyBadge({
          text: isLocal
            ? `⚠ ${cleanName} (${cleanCode}) runs on Local LAN Server${resp.remoteUrl ? ` • ${resp.remoteUrl}` : ''}. ${resp.message ?? ''}`
            : `✓ Verified: ${cleanName} (${cleanCode}) • Cloud ERP`,
          tone: isLocal ? 'danger' : 'success',
        });
      } else {
        setResolvedCompanyCode('');
        setResolvedCompanyName('');
        setCompanyBadge({ text: resp.message ?? 'No active company matches that Company Code.', tone: 'danger' });
      }
    } catch (e) {
      setErr(e instanceof ErpApiError ? e.message : 'Unable to verify company code.');
    } finally {
      setBusy(false);
    }
  };

  const validateAccount = (): boolean => {
    if (!fullName.trim()) { setErr('Full name is required.'); return false; }
    if (!username.trim()) { setErr('Username is required.'); return false; }
    if (!EMAIL_RE.test(email.trim())) { setErr('Valid email is required.'); return false; }
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) { setErr('Valid phone number is required (7–15 digits).'); return false; }
    if (companyCodeRequired && !companyCode.trim()) { setErr('Company Code is required for this server.'); return false; }
    if (!role || role.code.toUpperCase() === 'ADMIN') { setErr('Administrator accounts cannot be self-registered.'); return false; }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setErr('Password must be 8+ characters with a letter and number.');
      return false;
    }
    if (password !== confirm) { setErr('Passwords do not match.'); return false; }
    return true;
  };

  const handleSendOtp = async () => {
    setErr(null);
    setMsg(null);
    if (!validateAccount()) return;
    if (!captcha || !captchaAnswer.trim()) { setErr('CAPTCHA answer is required.'); return; }
    if (!role) return;
    setBusy(true);
    try {
      const ch = await requestRegistrationOtp({
        username: username.trim(),
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        role: role.code,
        mfaEnabled: true,
        captchaChallengeId: captcha.challengeId,
        captchaAnswer: captchaAnswer.trim(),
        companyCode: resolvedCompanyCode || companyCode.trim() || undefined,
        companyName: resolvedCompanyName || undefined,
      });
      setOtpChallengeId(ch.challengeId ?? null);
      setMsg(`${ch.message ?? 'Email OTP sent'}. Enter the 6-digit email OTP in Step 2 below.`);
    } catch (e) {
      const detail = e instanceof ErpApiError ? e.message : 'Unable to send email OTP.';
      setErr(detail);
      if (detail.toLowerCase().includes('captcha')) void loadCaptcha();
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyEmail = async () => {
    setErr(null);
    setMsg(null);
    if (mfaSetup && mfaSetup.registrationId) {
      setMfaModalOpen(true);
      return;
    }
    if (!otpChallengeId) { setErr('Complete CAPTCHA and send the email OTP first.'); return; }
    if (!emailOtp.trim()) { setErr('Email OTP is required.'); return; }
    if (!role) return;
    setBusy(true);
    try {
      const setup = await verifyRegistrationEmail({
        challengeId: otpChallengeId,
        otp: emailOtp.trim(),
        username: username.trim(),
        password,
        fullName: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        role: role.code,
        mfaEnabled: true,
        companyCode: resolvedCompanyCode || companyCode.trim() || undefined,
        companyName: resolvedCompanyName || undefined,
      });
      setMfaSetup(setup);
      setMfaModalOpen(true);
      setMsg('Email verified! Scan the QR code to finish Step 3 Authenticator setup.');
    } catch (e) {
      setErr(e instanceof ErpApiError ? e.message : 'Email OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteMfa = async (e: FormEvent) => {
    e.preventDefault();
    if (!mfaSetup?.registrationId) return;
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setTotpErr('Enter the current 6-digit authenticator code.');
      return;
    }
    setTotpErr(null);
    setBusy(true);
    try {
      const receiptRes = await completeRegistrationMfa(mfaSetup.registrationId, totpCode.trim(), mfaSetup.enrollmentToken);
      const receipt: RegistrationReceipt = {
        registrationId: mfaSetup.registrationId,
        status: 'PENDING_ADMIN_APPROVAL',
        statusToken: receiptRes.statusToken ?? '',
        username: username.trim(),
        fullName: fullName.trim(),
        email: email.trim(),
        requestedRole: role?.displayName ?? '',
        rejectionReason: '',
        submittedAt: receiptRes.submittedAt ?? formatBusinessDateTime(new Date()),
        reviewedAt: '',
        adminAlertsDispatched: Boolean(receiptRes.adminAlertsDispatched),
      };
      if (receipt.statusToken) {
        savePendingRegistrationReceipt(receipt);
        setSavedReceipt(receipt);
      }
      setMfaModalOpen(false);
      setTrackerReceipt(receipt);
    } catch (ex) {
      setTotpErr(ex instanceof ErpApiError ? ex.message : 'Authenticator verification failed.');
    } finally {
      setBusy(false);
    }
  };

  // Live Admin Approval Tracker View
  if (trackerReceipt) {
    const status = trackerReceipt.status.toUpperCase();
    const isApproved = status === 'APPROVED';
    const isRejected = status === 'REJECTED' || status === 'EXPIRED';
    const tone = isApproved ? 'success' : isRejected ? 'danger' : 'warning';
    return (
      <div className="space-y-4">
        <div className="text-center space-y-1">
          <StatusBadge
            status={isApproved ? 'APPROVED & ACTIVATED' : isRejected ? 'REQUEST NOT APPROVED' : 'AWAITING ADMIN REVIEW'}
            tone={tone}
          />
          <h2 className="auth-title">
            {isApproved ? 'Your Account Is Approved!' : isRejected ? 'Registration Request Declined' : 'Administrator Review in Progress'}
          </h2>
          <p className="auth-description">
            {isApproved
              ? 'An Administrator approved your account. You can sign in immediately with your username and security verification.'
              : isRejected
                ? trackerReceipt.rejectionReason || 'Your registration request was not approved by the Company Administrator.'
                : trackerReceipt.adminAlertsDispatched
                  ? 'Your Company Administrator has been alerted via Email / WhatsApp and is reviewing your account.'
                  : 'Your verified registration is queued in Administration → Registration Approvals.'}
          </p>
        </div>

        <div className="auth-stage-list">
          <div className="auth-stage-row">
            <span className="text-xs font-bold">1. Account Details & Password Secured</span>
            <StatusBadge status="DONE" tone="success" />
          </div>
          <div className="auth-stage-row">
            <span className="text-xs font-bold">2. Email OTP Verification</span>
            <StatusBadge status="DONE" tone="success" />
          </div>
          <div className="auth-stage-row">
            <span className="text-xs font-bold">3. Google / Microsoft Authenticator MFA</span>
            <StatusBadge status="DONE" tone="success" />
          </div>
          <div className="auth-stage-row">
            <span className="text-xs font-bold">4. Company Administrator Review</span>
            <StatusBadge status={isApproved ? 'APPROVED' : isRejected ? 'DECLINED' : 'PENDING'} tone={tone} />
          </div>
        </div>

        <div className="erp-card p-3 grid grid-cols-2 gap-2 text-xs">
          <div><span className="erp-fg-neutral">Applicant: </span><strong>{trackerReceipt.fullName || '—'}</strong></div>
          <div><span className="erp-fg-neutral">Username: </span><strong className="erp-mono">{trackerReceipt.username}</strong></div>
          <div><span className="erp-fg-neutral">Role: </span><strong>{trackerMeta.assignedRole || trackerReceipt.requestedRole || '—'}</strong></div>
          <div><span className="erp-fg-neutral">Request ID: </span><strong className="erp-mono">#{trackerReceipt.registrationId}</strong></div>
          {trackerMeta.companyName || trackerMeta.companyCode ? (
            <div className="col-span-2">
              <span className="erp-fg-neutral">Company: </span>
              <strong>{trackerMeta.companyName || ''} {trackerMeta.companyCode ? `(${trackerMeta.companyCode})` : ''}</strong>
            </div>
          ) : null}
          {trackerMeta.notifiedAdmins ? (
            <div className="col-span-2">
              <span className="erp-fg-neutral">Admin Alert: </span>
              <strong>{trackerMeta.notifiedAdmins}</strong>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap justify-center gap-2">
          {isApproved ? (
            <ErpButton
              roleVariant="approve"
              icon="approve"
              onClick={() => {
                clearPendingRegistrationReceipt();
                if (onApprovedProceed) onApprovedProceed(trackerReceipt.username);
                else onBack();
              }}
            >
              Proceed to Sign In →
            </ErpButton>
          ) : (
            <ErpButton roleVariant="secondary" icon="refresh" onClick={() => void pollStatus(true)}>
              Check Status Now
            </ErpButton>
          )}
          <ErpButton
            roleVariant="secondary"
            onClick={() => {
              if (isRejected) {
                clearPendingRegistrationReceipt();
                setSavedReceipt(null);
                setTrackerReceipt(null);
                void loadCaptcha();
              } else {
                onBack();
              }
            }}
          >
            {isRejected ? 'Start New Registration' : 'Back to Login'}
          </ErpButton>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-3">
        <div className="text-center space-y-1">
          <h2 className="auth-title">Create New Account</h2>
          <p className="auth-description">
            Non-Admin registration: CAPTCHA → Email OTP → Authenticator → Admin approval
          </p>
        </div>

        {err ? <div className="erp-card p-2.5 erp-tone-danger text-xs font-semibold" role="alert">{err}</div> : null}
        {msg ? <div className="erp-card p-2.5 erp-tone-success text-xs font-semibold" role="status">{msg}</div> : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <FormField label="Full name" icon="customer" required htmlFor="rg-name">
            <ErpInput id="rg-name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </FormField>
          <FormField label="Username" icon="key" required htmlFor="rg-user">
            <ErpInput id="rg-user" value={username} onChange={(e) => setUsername(e.target.value)} />
          </FormField>
          <FormField label="Email" icon="email" required htmlFor="rg-email">
            <ErpInput id="rg-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </FormField>
          <FormField label="Phone / Mobile" icon="phone" required htmlFor="rg-phone">
            <ErpInput id="rg-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </FormField>
          <div className="space-y-1">
            <FormField label="Company Code" icon="company" required={companyCodeRequired} htmlFor="rg-co">
              <div className="flex gap-2">
                <ErpInput
                  id="rg-co"
                  value={companyCode}
                  disabled={!companyCodeRequired && Boolean(resolvedCompanyCode)}
                  onChange={(e) => {
                    setCompanyCode(e.target.value);
                    if (companyCodeRequired && e.target.value.trim().toUpperCase() !== resolvedCompanyCode.toUpperCase()) {
                      setResolvedCompanyName('');
                    }
                  }}
                  placeholder="e.g. JASV-001"
                />
                {companyCodeRequired || !resolvedCompanyCode ? (
                  <ErpButton roleVariant="secondary" size="sm" disabled={busy} onClick={() => void handleVerifyCompany()}>
                    Verify
                  </ErpButton>
                ) : null}
              </div>
            </FormField>
            {companyBadge ? <div className={`text-xs font-semibold erp-fg-${companyBadge.tone}`}>{companyBadge.text}</div> : null}
          </div>
          <FormField label="Registration role" icon="security" htmlFor="rg-role">
            <ErpInput id="rg-role" value={role?.displayName ?? 'Unavailable'} readOnly />
          </FormField>
          <FormField label="Password" icon="lock" required htmlFor="rg-pw">
            <ErpInput id="rg-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8+ chars, letter & number" />
          </FormField>
          <FormField label="Confirm password" icon="lock" required htmlFor="rg-conf">
            <ErpInput id="rg-conf" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </FormField>
        </div>

        <div className="auth-step-box">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold erp-fg-primary">Step 1 • CAPTCHA</span>
            <CaptchaBox captcha={captcha} />
            <div className="flex-1 min-w-32">
              <ErpInput value={captchaAnswer} onChange={(e) => setCaptchaAnswer(e.target.value)} placeholder="Enter CAPTCHA code" />
            </div>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void loadCaptcha()}>
              Refresh
            </ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="email" className="auth-btn-sky" disabled={busy} onClick={() => void handleSendOtp()}>
              Send Email OTP
            </ErpButton>
          </div>
        </div>

        <div className="auth-step-box">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold erp-fg-info">Step 2 • Email OTP</span>
            <div className="flex-1 min-w-40">
              <ErpInput value={emailOtp} onChange={(e) => setEmailOtp(e.target.value)} placeholder="Enter 6-digit email OTP" />
            </div>
            <ErpButton roleVariant="secondary" size="sm" icon="approve" disabled={busy} onClick={() => void handleVerifyEmail()}>
              Verify Email OTP
            </ErpButton>
          </div>
        </div>

        <div className="auth-step-box flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold erp-fg-purple">Step 3 • Google / Microsoft Authenticator</span>
          <span className="text-xs erp-fg-neutral">
            {mfaSetup
              ? 'Email verified. Scan the QR code to submit for Admin Approval.'
              : 'Verify your email first. The QR scanner opens automatically.'}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {savedReceipt ? (
            <ErpButton roleVariant="secondary" size="sm" icon="clock" className="auth-btn-purple" onClick={() => setTrackerReceipt(savedReceipt)}>
              Track Saved Registration ({savedReceipt.username})
            </ErpButton>
          ) : null}
          <ErpButton roleVariant="secondary" size="sm" onClick={onBack}>
            Back to Login
          </ErpButton>
        </div>
      </div>

      <ModalFrame
        open={mfaModalOpen && Boolean(mfaSetup)}
        title="Set Up Authenticator"
        subtitle="Scan with Google or Microsoft Authenticator to complete registration"
        icon="security"
        size="sm"
        onClose={() => setMfaModalOpen(false)}
      >
        <form className="space-y-3" onSubmit={handleCompleteMfa}>
          <div className="flex justify-center">
            <QrCodePreview value={mfaSetup?.provisioningUri ?? ''} size={200} />
          </div>
          <FormField label="Manual Setup Key" icon="key" htmlFor="reg-mfa-key">
            <div className="flex gap-2">
              <ErpInput id="reg-mfa-key" value={mfaSetup?.manualSecret ?? ''} readOnly />
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="duplicate"
                onClick={() => {
                  if (mfaSetup?.manualSecret) {
                    void navigator.clipboard?.writeText(mfaSetup.manualSecret);
                    setCopiedKey(true);
                    window.setTimeout(() => setCopiedKey(false), 1800);
                  }
                }}
              >
                {copiedKey ? 'Copied' : 'Copy'}
              </ErpButton>
            </div>
          </FormField>
          <FormField label="6-Digit Authenticator Code" icon="security" required htmlFor="reg-mfa-code">
            <ErpInput id="reg-mfa-code" inputMode="numeric" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="Current 6-digit code" />
          </FormField>
          {totpErr ? <div className="erp-card p-2.5 erp-tone-danger text-xs font-semibold">{totpErr}</div> : null}
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" size="sm" onClick={() => setMfaModalOpen(false)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="approve" size="sm" icon="security" disabled={busy}>
              {busy ? 'Submitting…' : 'Verify & Submit for Approval'}
            </ErpButton>
          </div>
        </form>
      </ModalFrame>
    </>
  );
}
