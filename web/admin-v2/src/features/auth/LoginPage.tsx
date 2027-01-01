import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpApiError } from '../../core/api/errorMapper';
import {
  completeLoginMfa,
  completeLoginNotify,
  fetchAccountStatus,
  fetchLicenseStatus,
  fetchLoginMfaEnrollment,
  fetchLoginRoles,
  fetchRegistrationStatus,
  fetchSetupStatus,
  isLicenseWriteAllowed,
  loadPendingRegistrationReceipt,
  loadRememberedSlot,
  loginWithPassword,
  normalizeRoleCode,
  savePendingRegistrationReceipt,
  saveRememberedSlot,
  setStoredToken,
  type LicenseStatusDto,
  type LoginMfaEnrollmentResponseDto,
  type LoginResponseDto,
  type LoginUserPayload,
  type RegistrationReceipt,
  type RoleOptionDto,
  type SetupStatusDto,
} from '../../core/auth/authApi';
import { useTheme } from '../../core/ui/ThemeProvider';
import {
  ForcedPasswordChangeModal,
  LicenseActivationModal,
  MfaEnrollmentModal,
  MfaRecoveryModal,
  PreAuthAiHelpModal,
  PrimaryAdminBootstrapModal,
} from './AuthDialogs';
import { PasswordResetFlow, RegistrationFlow } from './AuthFlows';
import { AuthShellLayout } from './AuthShell';

export function LoginPage({
  initialLicense,
  initialSetup,
  onAuthenticated,
}: {
  initialLicense?: LicenseStatusDto | null;
  initialSetup?: SetupStatusDto | null;
  onAuthenticated: (token: string, user?: LoginUserPayload | null) => Promise<void> | void;
}) {
  const { theme, toggleTheme } = useTheme();
  const [view, setView] = useState<'login' | 'reset' | 'register'>('login');

  // Role Master & stealth Super Admin mode
  const [roles, setRoles] = useState<RoleOptionDto[]>([]);
  const [selectedRoleCode, setSelectedRoleCode] = useState('');
  const [ownerStealthMode, setOwnerStealthMode] = useState(false);
  const logoTapRef = useRef<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });

  // Form fields & Remember Me (identity + role only)
  const initialStd = loadRememberedSlot('STANDARD');
  const [identity, setIdentity] = useState(initialStd.identity);
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(initialStd.remember);

  // Field-level inline errors
  const [identityErr, setIdentityErr] = useState<string | null>(null);
  const [passwordErr, setPasswordErr] = useState<string | null>(null);
  const [roleErr, setRoleErr] = useState<string | null>(null);
  const [otpErr, setOtpErr] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; tone: 'error' | 'success' | 'info' } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // MFA challenge & enrollment
  const [mfaChallengeId, setMfaChallengeId] = useState<string | null>(null);
  const [maskedDest, setMaskedDest] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [enrollmentSetup, setEnrollmentSetup] = useState<LoginMfaEnrollmentResponseDto | null>(null);
  const [enrollmentOpen, setEnrollmentOpen] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);

  // Forced password change
  const [forcedChangeUser, setForcedChangeUser] = useState<{ id: number; token: string; user: LoginUserPayload } | null>(null);

  // License & First-Admin gate
  const [license, setLicense] = useState<LicenseStatusDto | null>(initialLicense ?? null);
  const [setup, setSetup] = useState<SetupStatusDto | null>(initialSetup ?? null);
  const [licenseModalOpen, setLicenseModalOpen] = useState(false);
  const [bootstrapModalOpen, setBootstrapModalOpen] = useState(false);
  const [initialBootstrapPrompted, setInitialBootstrapPrompted] = useState(false);

  // Lockout incident banner & 10s Live Sentinel poller
  const [lockout, setLockout] = useState<{
    ticketId: string | null;
    token: string | null;
    unlocked: boolean;
    forcePasswordChange: boolean;
    statusText: string;
  } | null>(null);
  const [copiedTicket, setCopiedTicket] = useState(false);

  // Pending Registration receipt tracking
  const [trackedReg, setTrackedReg] = useState<RegistrationReceipt | null>(() => loadPendingRegistrationReceipt());
  const [regInitialOpen, setRegInitialOpen] = useState<RegistrationReceipt | null>(null);

  // Pre-auth AI Help modal
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');

  const adminMissing = Boolean(setup?.requiresAdminSetup);
  const licenseActive = license ? isLicenseWriteAllowed(license) : true;
  const expiredWithAdmin = (license?.status ?? '').toUpperCase() === 'EXPIRED' && !adminMissing;
  const loginLockedByLicense = license !== null && !licenseActive && !expiredWithAdmin;

  const refreshGate = useCallback(async (promptAdmin = false) => {
    const [licRes, setupRes] = await Promise.allSettled([fetchLicenseStatus(), fetchSetupStatus()]);
    const nextLic = licRes.status === 'fulfilled' ? licRes.value : null;
    const nextSetup = setupRes.status === 'fulfilled' ? setupRes.value : null;
    if (nextLic) setLicense(nextLic);
    if (nextSetup) setSetup(nextSetup);
    const active = nextLic ? isLicenseWriteAllowed(nextLic) : false;
    if (active && nextSetup?.requiresAdminSetup && (promptAdmin || !initialBootstrapPrompted)) {
      setInitialBootstrapPrompted(true);
      setBootstrapModalOpen(true);
    }
  }, [initialBootstrapPrompted]);

  const loadRoles = useCallback(async () => {
    try {
      const list = await fetchLoginRoles();
      setRoles(list);
      const savedRole = normalizeRoleCode(loadRememberedSlot('STANDARD').role);
      const match =
        list.find((r) => normalizeRoleCode(r.code) === savedRole) ??
        list.find((r) => normalizeRoleCode(r.code) === 'ADMIN') ??
        list[0];
      if (match) setSelectedRoleCode(normalizeRoleCode(match.code));
      if (list.length === 0) setRoleErr('No active roles are available in Role Master.');
    } catch (ex) {
      setRoleErr(ex instanceof ErpApiError ? ex.message : 'Unable to load Role Master.');
    }
  }, []);

  useEffect(() => {
    void loadRoles();
    if (!initialLicense && !initialSetup) {
      void refreshGate(false);
    } else if (initialLicense && isLicenseWriteAllowed(initialLicense) && initialSetup?.requiresAdminSetup && !initialBootstrapPrompted) {
      setInitialBootstrapPrompted(true);
      setBootstrapModalOpen(true);
    }
    // Probe saved registration status
    const saved = loadPendingRegistrationReceipt();
    if (saved && saved.registrationId > 0 && saved.statusToken) {
      void fetchRegistrationStatus(saved.registrationId, saved.statusToken)
        .then((resp) => {
          if (!resp.found) return;
          const st = (resp.status ?? '').toUpperCase();
          if (st === 'APPROVED') {
            if (!identity && resp.username) setIdentity(resp.username);
            setTrackedReg(null);
            setMessage({ text: `Account approved (${resp.username ?? saved.username})! Sign in with your password.`, tone: 'success' });
          } else {
            const next: RegistrationReceipt = {
              ...saved,
              status: st || saved.status,
              username: resp.username || saved.username,
              rejectionReason: resp.rejectionReason ?? '',
            };
            savePendingRegistrationReceipt(next);
            setTrackedReg(next);
          }
        })
        .catch(() => {
          // Non-fatal startup probe
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleOwnerStealth = useCallback(
    (enabled: boolean) => {
      if (enabled && loginLockedByLicense) return;
      setOwnerStealthMode(enabled);
      setRoleErr(null);
      setMfaChallengeId(null);
      setEnrollmentSetup(null);
      setOtp('');
      const slot = loadRememberedSlot(enabled ? 'OWNER' : 'STANDARD');
      setIdentity(slot.identity);
      setRememberMe(slot.remember);
      setPassword('');
      if (!enabled && roles.length > 0) {
        const match =
          roles.find((r) => normalizeRoleCode(r.code) === normalizeRoleCode(slot.role)) ??
          roles.find((r) => normalizeRoleCode(r.code) === 'ADMIN') ??
          roles[0];
        if (match) setSelectedRoleCode(normalizeRoleCode(match.code));
      }
      setMessage(
        enabled
          ? { text: 'Platform Owner Sign-In enabled. Enter SuperAdmin credentials (Ctrl+Shift+S to exit).', tone: 'info' }
          : null
      );
    },
    [loginLockedByLicense, roles]
  );

  // Ctrl+Shift+S enters/exits Super Admin Stealth Mode; Esc exits it
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (view !== 'login') return;
      if (e.ctrlKey && e.shiftKey && e.key.toUpperCase() === 'S') {
        e.preventDefault();
        toggleOwnerStealth(!ownerStealthMode);
      } else if (e.key === 'Escape' && ownerStealthMode) {
        e.preventDefault();
        toggleOwnerStealth(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, ownerStealthMode, toggleOwnerStealth]);

  const handleEmblemTap = () => {
    const now = Date.now();
    if (now - logoTapRef.current.lastMs > 1800) {
      logoTapRef.current.count = 0;
    }
    logoTapRef.current.lastMs = now;
    logoTapRef.current.count += 1;
    if (logoTapRef.current.count >= 5) {
      logoTapRef.current.count = 0;
      toggleOwnerStealth(!ownerStealthMode);
    }
  };

  // Live 10s Unlock Sentinel Poller while locked out
  const checkUnlockStatus = useCallback(
    async (manual = false) => {
      if (!identity.trim() || !lockout) return;
      if (manual) {
        setLockout((prev) => (prev ? { ...prev, statusText: 'Checking unlock status…' } : prev));
      }
      try {
        const st = await fetchAccountStatus(identity, lockout.token, lockout.ticketId);
        if (!st.exists) return;
        if (!st.locked) {
          setLockout({
            ticketId: lockout.ticketId,
            token: lockout.token,
            unlocked: true,
            forcePasswordChange: Boolean(st.forcePasswordChange),
            statusText: 'Ready for sign in.',
          });
          setPasswordErr(null);
          setMessage({ text: 'Account Unlocked by Super Admin! You may now sign in.', tone: 'success' });
        } else {
          const upgradedTicket = st.ticketId?.trim() || lockout.ticketId;
          setLockout({
            ticketId: upgradedTicket,
            token: lockout.token,
            unlocked: false,
            forcePasswordChange: false,
            statusText: manual
              ? `Checked just now — account remains locked${upgradedTicket ? ` (Ticket #${upgradedTicket})` : ''}. Auto-checking every 10s…`
              : 'Live Sentinel: Checking unlock status every 10s…',
          });
        }
      } catch {
        if (manual) {
          setLockout((prev) => (prev ? { ...prev, statusText: 'Could not reach server. Retrying every 10s…' } : prev));
        }
      }
    },
    [identity, lockout]
  );

  useEffect(() => {
    if (!lockout || lockout.unlocked) return;
    const timer = window.setInterval(() => {
      void checkUnlockStatus(false);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [lockout, checkUnlockStatus]);

  const effectiveRole = ownerStealthMode ? 'SUPER_ADMIN' : selectedRoleCode;
  const roleRequiresOtp = Boolean(effectiveRole) && effectiveRole !== 'ADMIN' && effectiveRole !== 'SUPER_ADMIN';
  const showOtpPanel = roleRequiresOtp || Boolean(mfaChallengeId) || Boolean(enrollmentSetup);

  const finalizeSession = async (res: LoginResponseDto) => {
    const token = res.accessToken;
    const user = res.user;
    if (!token || !user) return;
    setStoredToken(token);
    saveRememberedSlot(ownerStealthMode ? 'OWNER' : 'STANDARD', rememberMe, identity, effectiveRole);
    setLockout(null);
    if (user.forcePasswordChange && user.id) {
      setForcedChangeUser({ id: user.id, token, user });
      return;
    }
    if (user.id) void completeLoginNotify(user.id);
    if (ownerStealthMode) setOwnerStealthMode(false);
    await onAuthenticated(token, user);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIdentityErr(null);
    setPasswordErr(null);
    setRoleErr(null);
    setOtpErr(null);
    setMessage(null);

    if (enrollmentSetup && !otp.trim()) {
      setEnrollmentOpen(true);
      return;
    }

    if (mfaChallengeId) {
      if (!otp.trim()) {
        setOtpErr('Verification code is required.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await completeLoginMfa(mfaChallengeId, otp);
        if (res.success && res.accessToken) {
          setMfaChallengeId(null);
          setOtp('');
          setEnrollmentSetup(null);
          await finalizeSession(res);
          return;
        }
        setOtpErr(res.message ?? 'Invalid or expired verification code.');
      } catch (ex) {
        const detail = ex instanceof ErpApiError ? ex.message : 'MFA verification failed.';
        const lower = detail.toLowerCase();
        if (lower.includes('locked') || lower.includes('too many')) {
          const ticketId = ex instanceof ErpApiError ? ex.outcome.incidentTicketId ?? null : null;
          const token = ex instanceof ErpApiError ? ex.outcome.lockStatusToken ?? null : null;
          setMfaChallengeId(null);
          setLockout({
            ticketId,
            token,
            unlocked: false,
            forcePasswordChange: false,
            statusText: ticketId
              ? 'Live Sentinel: Checking unlock status every 10s…'
              : 'Ready for Forgot Password recovery (also monitoring for administrator unlock)…',
          });
          setMessage({ text: detail, tone: 'error' });
        }
        setOtpErr(detail);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    let valid = true;
    if (!identity.trim()) { setIdentityErr('Email or username is required.'); valid = false; }
    if (!password) { setPasswordErr('Password is required.'); valid = false; }
    if (!ownerStealthMode && !effectiveRole) { setRoleErr('Role is required.'); valid = false; }
    if (!valid) {
      setMessage({ text: 'Please correct the highlighted fields.', tone: 'error' });
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginWithPassword(identity, password);
      if (res.pendingRegistrationId && res.pendingRegistrationStatusToken) {
        const receipt: RegistrationReceipt = {
          registrationId: res.pendingRegistrationId,
          status: res.pendingRegistrationStatus ?? 'PENDING_ADMIN_APPROVAL',
          statusToken: res.pendingRegistrationStatusToken,
          username: res.pendingRegistrationUsername ?? identity.trim(),
          fullName: res.pendingRegistrationFullName ?? '',
          email: res.pendingRegistrationEmail ?? '',
          requestedRole: res.pendingRegistrationRole ?? '',
          rejectionReason: res.pendingRegistrationRejectionReason ?? '',
          submittedAt: res.pendingRegistrationSubmittedAt ?? '',
          reviewedAt: res.pendingRegistrationReviewedAt ?? '',
          adminAlertsDispatched: true,
        };
        savePendingRegistrationReceipt(receipt);
        setTrackedReg(receipt);
        setRegInitialOpen(receipt);
        setView('register');
        return;
      }

      if (res.user) {
        const actualRole = normalizeRoleCode(res.user.role);
        if (actualRole && effectiveRole && actualRole !== effectiveRole) {
          setRoleErr('Selected role does not match this user account.');
          setMessage({ text: 'Please select the role assigned to this account.', tone: 'error' });
          return;
        }
      }

      if (res.mfaRequired && res.challengeId) {
        setMfaChallengeId(res.challengeId);
        setMaskedDest(res.maskedDestination ?? null);
        // Check whether server expects first-time authenticator QR enrollment
        const enroll = await fetchLoginMfaEnrollment(res.challengeId).catch(() => null);
        if (enroll && enroll.success && enroll.provisioningUri) {
          setEnrollmentSetup(enroll);
          setEnrollmentOpen(true);
        } else {
          setMessage({
            text: `Enter the current 6-digit code from ${res.maskedDestination || 'your authenticator / registered email'}.`,
            tone: 'info',
          });
        }
        return;
      }

      if (res.incidentTicketId || res.lockStatusToken || (res.message ?? '').toLowerCase().includes('locked')) {
        setLockout({
          ticketId: res.incidentTicketId ?? null,
          token: res.lockStatusToken ?? null,
          unlocked: false,
          forcePasswordChange: false,
          statusText: res.incidentTicketId
            ? 'Live Sentinel: Checking unlock status every 10s…'
            : 'Ready for Forgot Password recovery (also monitoring for administrator unlock)…',
        });
        setPasswordErr(res.message ?? 'Account is locked.');
        setMessage({ text: res.message ?? 'Account is locked.', tone: 'error' });
        return;
      }

      if (res.success && res.accessToken) {
        await finalizeSession(res);
        return;
      }
      setMessage({ text: res.message ?? 'Invalid email, username, phone or password.', tone: 'error' });
    } catch (ex) {
      const detail = ex instanceof ErpApiError ? ex.message : 'Unable to reach backend server.';
      const lower = detail.toLowerCase();
      if (lower.includes('locked') || lower.includes('too many sign-in')) {
        const ticketId = ex instanceof ErpApiError ? ex.outcome.incidentTicketId ?? null : null;
        const token = ex instanceof ErpApiError ? ex.outcome.lockStatusToken ?? null : null;
        setLockout({
          ticketId,
          token,
          unlocked: false,
          forcePasswordChange: false,
          statusText: ticketId
            ? 'Live Sentinel: Checking unlock status every 10s…'
            : 'Ready for Forgot Password recovery (also monitoring for administrator unlock)…',
        });
      }
      setPasswordErr(lower.includes('password') || lower.includes('locked') || lower.includes('attempt') ? detail : null);
      setMessage({ text: detail, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShellLayout companyNameFallback={license?.companyName} onLogoTap={handleEmblemTap}>
      <section className={`auth-card ${view === 'register' ? 'auth-card-wide' : view === 'reset' ? 'auth-card-medium' : ''}`.trim()}>
        {view === 'reset' ? (
          <PasswordResetFlow
            onBack={() => setView('login')}
            onResetComplete={(id) => {
              setIdentity(id);
              setPassword('');
              setView('login');
              setMessage({ text: 'Password updated successfully. Sign in with your new password.', tone: 'success' });
            }}
            onLockout={(id, detail, ticketId, token) => {
              setIdentity(id);
              setPassword('');
              setView('login');
              setLockout({
                ticketId: ticketId ?? null,
                token: token ?? null,
                unlocked: false,
                forcePasswordChange: false,
                statusText: 'Live Sentinel: Checking unlock status every 10s…',
              });
              setMessage({ text: detail, tone: 'error' });
            }}
          />
        ) : view === 'register' ? (
          <RegistrationFlow
            initialReceipt={regInitialOpen}
            onBack={() => {
              setRegInitialOpen(null);
              setView('login');
            }}
            onApprovedProceed={(approvedUser) => {
              setRegInitialOpen(null);
              setTrackedReg(null);
              setIdentity(approvedUser);
              setPassword('');
              setView('login');
              setMessage({ text: 'Account approved! Sign in with your password and security verification.', tone: 'success' });
            }}
          />
        ) : (
          <form className="space-y-3" onSubmit={handleSubmit}>
            <div className="flex flex-col items-center text-center gap-1">
              <div
                className="auth-section-icon auth-emblem-clickable"
                role="button"
                tabIndex={-1}
                aria-label="Sign in emblem"
                onClick={handleEmblemTap}
              >
                <ErpIcon name="security" size={24} tone={ownerStealthMode ? 'warning' : 'primary'} />
              </div>
              <div className="auth-eyebrow">Welcome Back</div>
              <h2 className="auth-title">Sign in to your account</h2>
              <p className="auth-description">Role-aware secure access</p>
            </div>

            {loginLockedByLicense ? (
              <div className="erp-card p-3 erp-tone-danger text-xs font-semibold text-center">
                Terminal license required before creating an Administrator account or signing in. Click &quot;Terminal License &amp; Machine Activation&quot; below.
              </div>
            ) : null}

            {lockout ? (
              <div className={`auth-incident-banner ${lockout.unlocked ? 'auth-incident-unlocked' : ''}`.trim()}>
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 text-xs">
                    <div className="font-extrabold">
                      {lockout.unlocked
                        ? 'Account Unlocked by Super Admin!'
                        : lockout.ticketId
                          ? 'Account Permanently Locked'
                          : 'Administrator Account Temporarily Locked'}
                    </div>
                    <div>
                      {lockout.unlocked
                        ? lockout.forcePasswordChange
                          ? 'Temporary credentials active. Sign in to set your permanent password.'
                          : 'Your account is active. Enter your password to sign in.'
                        : lockout.ticketId
                          ? 'Super Admin has been alerted via high-priority Email & WhatsApp.'
                          : 'Use Forgot Password to reset (1 attempt — failing once permanently locks your ID).'}
                    </div>
                    {lockout.ticketId ? (
                      <div className="flex items-center gap-2 pt-0.5">
                        <StatusBadge status={`Ticket #${lockout.ticketId}`} tone="danger" />
                        <ErpButton
                          roleVariant="secondary"
                          size="sm"
                          icon="duplicate"
                          onClick={() => {
                            if (lockout.ticketId) {
                              void navigator.clipboard?.writeText(lockout.ticketId);
                              setCopiedTicket(true);
                              window.setTimeout(() => setCopiedTicket(false), 1800);
                            }
                          }}
                        >
                          {copiedTicket ? 'Copied!' : 'Copy'}
                        </ErpButton>
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs">
                  <span className="erp-fg-neutral">{lockout.statusText}</span>
                  <div className="flex gap-2">
                    <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void checkUnlockStatus(true)}>
                      Check Status Now
                    </ErpButton>
                    <ErpButton
                      roleVariant="secondary"
                      size="sm"
                      icon="ai"
                      onClick={() => {
                        setAiPrompt(
                          lockout.ticketId
                            ? `Track my Passlock ticket ${lockout.ticketId} and explain how to unlock my account safely.`
                            : 'Check current Passlock status and how to unlock my account safely.'
                        );
                        setAiOpen(true);
                      }}
                    >
                      Ask AI &amp; Track
                    </ErpButton>
                  </div>
                </div>
              </div>
            ) : null}

            <FormField label="Email or username" icon="customer" required htmlFor="auth-identity" error={identityErr ?? undefined}>
              <ErpInput
                id="auth-identity"
                autoComplete="username"
                disabled={loginLockedByLicense}
                value={identity}
                onChange={(e) => {
                  setIdentity(e.target.value);
                  setIdentityErr(null);
                  setMfaChallengeId(null);
                  setEnrollmentSetup(null);
                }}
                placeholder="Email, username or mobile"
              />
            </FormField>

            <FormField label="Password" icon="lock" required htmlFor="auth-password" error={passwordErr ?? undefined}>
              <ErpInput
                id="auth-password"
                type="password"
                autoComplete="current-password"
                disabled={loginLockedByLicense}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setPasswordErr(null);
                  setMfaChallengeId(null);
                  setEnrollmentSetup(null);
                }}
                placeholder="Password"
              />
            </FormField>

            <FormField label="Role" icon="security" required htmlFor="auth-role" error={roleErr ?? undefined}>
              <ErpSelect
                id="auth-role"
                disabled={loginLockedByLicense || ownerStealthMode || roles.length === 0}
                value={ownerStealthMode ? '__OWNER__' : selectedRoleCode}
                onChange={(e) => {
                  setSelectedRoleCode(e.target.value);
                  setRoleErr(null);
                  setMfaChallengeId(null);
                  setEnrollmentSetup(null);
                }}
              >
                {ownerStealthMode ? (
                  <option value="__OWNER__">Platform Owner Mode (Hidden)</option>
                ) : (
                  <>
                    {roles.length === 0 ? <option value="">Select your role</option> : null}
                    {roles.map((r) => (
                      <option key={r.code} value={normalizeRoleCode(r.code)}>
                        {r.displayName}
                      </option>
                    ))}
                  </>
                )}
              </ErpSelect>
            </FormField>

            {showOtpPanel ? (
              <FormField label="Authenticator verification code" icon="key" htmlFor="auth-otp" error={otpErr ?? undefined}>
                <div className="flex gap-2">
                  <ErpInput
                    id="auth-otp"
                    inputMode="numeric"
                    disabled={!mfaChallengeId}
                    value={otp}
                    onChange={(e) => {
                      setOtp(e.target.value);
                      setOtpErr(null);
                    }}
                    placeholder={
                      enrollmentSetup
                        ? 'Scan QR code, then enter 6-digit code'
                        : !mfaChallengeId
                          ? 'Authenticator code required after password check'
                          : `6-digit code from ${maskedDest || 'authenticator'}`
                    }
                  />
                  <ErpButton
                    roleVariant="secondary"
                    size="sm"
                    onClick={() => {
                      if (enrollmentSetup) setEnrollmentOpen(true);
                      else setRecoveryOpen(true);
                    }}
                  >
                    {enrollmentSetup ? 'View QR Code' : 'Get Help'}
                  </ErpButton>
                </div>
              </FormField>
            ) : null}

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <ErpToggleSwitch
                  id="auth-remember"
                  checked={rememberMe}
                  disabled={loginLockedByLicense}
                  onChange={(next) => {
                    setRememberMe(next);
                    saveRememberedSlot(
                      ownerStealthMode ? 'OWNER' : 'STANDARD',
                      next,
                      next ? identity : '',
                      next ? effectiveRole : ''
                    );
                  }}
                  label="Remember Me"
                  tone="primary"
                />
                <ErpButton roleVariant="secondary" size="sm" onClick={toggleTheme}>
                  {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
                </ErpButton>
              </div>
              {rememberMe ? (
                <div className="erp-field-hint">Username &amp; Role saved on this device; browser manages password autofill securely.</div>
              ) : null}
            </div>

            <ErpButton type="submit" roleVariant="primary" size="lg" icon="key" className="w-full" disabled={submitting || loginLockedByLicense}>
              {submitting
                ? 'SIGNING IN…'
                : enrollmentSetup
                  ? 'SCAN QR & VERIFY'
                  : mfaChallengeId
                    ? 'VERIFY AUTHENTICATOR'
                    : 'LOGIN'}
            </ErpButton>

            <div className="auth-divider-row">
              <span className="auth-divider-line" />
              <span className="text-xs font-bold erp-fg-neutral">OR</span>
              <span className="auth-divider-line" />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="create"
                className="auth-btn-emerald"
                disabled={loginLockedByLicense}
                onClick={() => {
                  toggleOwnerStealth(false);
                  setRegInitialOpen(null);
                  setView('register');
                }}
              >
                Create a new User account
              </ErpButton>
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="security"
                className="auth-btn-purple"
                onClick={() => setLicenseModalOpen(true)}
              >
                Terminal License &amp; Activation
              </ErpButton>
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="email"
                className="auth-btn-sky"
                disabled={loginLockedByLicense}
                onClick={() =>
                  setMessage({
                    text: 'Company email / OTP settings are managed after Admin sign-in under Settings → Email.',
                    tone: 'info',
                  })
                }
              >
                Configure Email / OTP Settings
              </ErpButton>
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="key"
                className="auth-btn-amber"
                disabled={loginLockedByLicense}
                onClick={() => {
                  toggleOwnerStealth(false);
                  setView('reset');
                }}
              >
                Forgot Password?
              </ErpButton>
            </div>

            {trackedReg ? (
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="clock"
                className="w-full auth-btn-purple"
                onClick={() => {
                  setRegInitialOpen(trackedReg);
                  setView('register');
                }}
              >
                {trackedReg.status === 'REJECTED' || trackedReg.status === 'EXPIRED'
                  ? `View Registration Decision (${trackedReg.username})`
                  : `Track Pending Registration (${trackedReg.username})`}
              </ErpButton>
            ) : null}

            {message ? (
              <div
                className={`text-xs text-center font-semibold pt-1 ${
                  message.tone === 'error'
                    ? 'erp-fg-danger'
                    : message.tone === 'success'
                      ? 'erp-fg-success'
                      : 'erp-fg-info'
                }`}
                role={message.tone === 'error' ? 'alert' : 'status'}
              >
                {message.text}
              </div>
            ) : null}
          </form>
        )}
      </section>

      <div className="auth-ai-fab">
        <ErpButton
          roleVariant="secondary"
          size="sm"
          icon="ai"
          onClick={() => {
            setAiPrompt('');
            setAiOpen(true);
          }}
        >
          Jasvi AI Help &amp; Track Ticket
        </ErpButton>
      </div>

      <MfaEnrollmentModal
        open={enrollmentOpen}
        setup={enrollmentSetup}
        challengeId={mfaChallengeId}
        onVerified={(res) => {
          setEnrollmentOpen(false);
          setEnrollmentSetup(null);
          setMfaChallengeId(null);
          void finalizeSession(res);
        }}
        onClose={() => setEnrollmentOpen(false)}
      />

      <MfaRecoveryModal
        open={recoveryOpen}
        loginChallengeId={mfaChallengeId}
        onResetReady={(setupRes) => {
          setRecoveryOpen(false);
          setMfaChallengeId(setupRes.challengeId ?? mfaChallengeId);
          setEnrollmentSetup(setupRes);
          setEnrollmentOpen(true);
        }}
        onClose={() => setRecoveryOpen(false)}
      />

      <ForcedPasswordChangeModal
        open={Boolean(forcedChangeUser)}
        userId={forcedChangeUser?.id ?? 0}
        initialTempPassword={password}
        onSuccess={(newPwd) => {
          const pending = forcedChangeUser;
          setForcedChangeUser(null);
          setPassword(newPwd);
          if (pending) {
            void onAuthenticated(pending.token, { ...pending.user, forcePasswordChange: false });
          }
        }}
        onCancel={() => {
          setForcedChangeUser(null);
          setStoredToken(null);
          setMessage({ text: 'Password update cancelled. Sign in again to continue.', tone: 'info' });
        }}
      />

      <PrimaryAdminBootstrapModal
        open={bootstrapModalOpen}
        licenseCompanyName={license?.companyName}
        onCreated={(adminUsername) => {
          setBootstrapModalOpen(false);
          setIdentity(adminUsername);
          setPassword('');
          void loadRoles();
          void refreshGate(false);
          setMessage({ text: `Primary Administrator '${adminUsername}' created! Please sign in.`, tone: 'success' });
        }}
        onClose={() => setBootstrapModalOpen(false)}
      />

      <LicenseActivationModal
        open={licenseModalOpen}
        license={license}
        onRefreshed={() => void refreshGate(true)}
        onClose={() => setLicenseModalOpen(false)}
      />

      <PreAuthAiHelpModal
        open={aiOpen}
        initialPrompt={aiPrompt}
        context={{
          ticketId: lockout?.ticketId ?? undefined,
          identity: identity.trim() || undefined,
          lockStatusToken: lockout?.token ?? undefined,
          registrationId: trackedReg?.registrationId ?? null,
          registrationStatusToken: trackedReg?.statusToken ?? undefined,
          errors: message?.tone === 'error' ? [message.text] : undefined,
        }}
        onClose={() => setAiOpen(false)}
      />
    </AuthShellLayout>
  );
}
