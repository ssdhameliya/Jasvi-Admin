import { useEffect, useState, type FormEvent } from 'react';
import { ErpButton, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { ErpApiError } from '../../core/api/errorMapper';
import {
  activateLicenseKey,
  bootstrapPrimaryAdmin,
  changeOwnPassword,
  completeLoginMfa,
  completeLoginMfaRecovery,
  fetchLicenseCatalog,
  fetchLicenseUpiPayload,
  refreshLicenseFromCloud,
  requestLoginMfaRecovery,
  sendPreAuthAiChat,
  submitLicenseLead,
  type LicenseCatalogDto,
  type LicenseStatusDto,
  type LicenseUpiPayloadDto,
  type LoginMfaEnrollmentResponseDto,
  type LoginResponseDto,
} from '../../core/auth/authApi';
import { loadCachedBrandSnapshot } from '../../core/auth/authBranding';
import { formatBusinessDate, formatInr } from '../../core/clock/businessClock';
import { QrCodePreview } from './AuthShell';

export function MfaEnrollmentModal({
  open,
  setup,
  challengeId,
  onVerified,
  onClose,
}: {
  open: boolean;
  setup: LoginMfaEnrollmentResponseDto | null;
  challengeId: string | null;
  onVerified: (resp: LoginResponseDto) => void;
  onClose: () => void;
}) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!challengeId) return;
    if (!/^\d{6}$/.test(code.trim())) {
      setErr('Enter the current 6-digit authenticator code.');
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const res = await completeLoginMfa(challengeId, code.trim());
      if (res.success && res.accessToken) {
        setCode('');
        onVerified(res);
      } else {
        setErr(res.message ?? 'Authenticator verification failed.');
      }
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'Authenticator verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame
      open={open && Boolean(setup)}
      title="Set Up Authenticator"
      subtitle="Secure this account with Google or Microsoft Authenticator"
      icon="security"
      size="sm"
      onClose={onClose}
    >
      <form className="space-y-3" onSubmit={submit}>
        <p className="text-xs erp-fg-neutral m-0">
          {setup?.message || 'Scan the QR code below, then enter the current 6-digit code.'}
        </p>
        <div className="flex justify-center">
          <QrCodePreview value={setup?.provisioningUri ?? ''} size={200} />
        </div>
        <FormField label="Manual Setup Key" icon="key" htmlFor="mfa-enroll-key">
          <div className="flex gap-2">
            <ErpInput id="mfa-enroll-key" value={setup?.manualSecret ?? ''} readOnly />
            <ErpButton
              roleVariant="secondary"
              size="sm"
              icon="duplicate"
              onClick={() => {
                if (setup?.manualSecret) {
                  void navigator.clipboard?.writeText(setup.manualSecret);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </ErpButton>
          </div>
        </FormField>
        <FormField label="6-Digit Authenticator Code" icon="security" required htmlFor="mfa-enroll-code">
          <ErpInput
            id="mfa-enroll-code"
            inputMode="numeric"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Current 6-digit code"
          />
        </FormField>
        {err ? <div className="erp-card p-2.5 erp-tone-danger text-xs font-semibold">{err}</div> : null}
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="secondary" size="sm" onClick={onClose}>
            Cancel
          </ErpButton>
          <ErpButton type="submit" roleVariant="approve" size="sm" icon="security" disabled={busy}>
            {busy ? 'Verifying…' : 'Verify & Continue'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}

export function MfaRecoveryModal({
  open,
  loginChallengeId,
  onResetReady,
  onClose,
}: {
  open: boolean;
  loginChallengeId: string | null;
  onResetReady: (setup: LoginMfaEnrollmentResponseDto) => void;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'info' | 'otp'>('info');
  const [recoveryChallengeId, setRecoveryChallengeId] = useState('');
  const [maskedDest, setMaskedDest] = useState('');
  const [otp, setOtp] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const startRecovery = async () => {
    if (!loginChallengeId) return;
    setErr(null);
    setBusy(true);
    try {
      const res = await requestLoginMfaRecovery(loginChallengeId);
      setRecoveryChallengeId(res.challengeId ?? '');
      setMaskedDest(res.maskedDestination ?? 'your registered email');
      setStep('otp');
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'Unable to start authenticator recovery.');
    } finally {
      setBusy(false);
    }
  };

  const completeRecovery = async (e: FormEvent) => {
    e.preventDefault();
    if (!loginChallengeId || !recoveryChallengeId) return;
    if (!/^\d{6}$/.test(otp.trim())) {
      setErr('Enter the 6-digit email verification code.');
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const setup = await completeLoginMfaRecovery(loginChallengeId, recoveryChallengeId, otp.trim());
      setStep('info');
      setOtp('');
      onResetReady(setup);
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'Email verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame
      open={open}
      title={step === 'info' ? 'Authenticator Help' : 'Reset Authenticator'}
      subtitle={step === 'info' ? 'Lost or changed your authenticator phone?' : `Code sent to ${maskedDest}`}
      icon="security"
      size="sm"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        {err ? <div className="erp-card p-2.5 erp-tone-danger font-semibold">{err}</div> : null}
        {step === 'info' ? (
          <>
            <p className="m-0">
              If the phone was lost, replaced, or the authenticator entry was deleted, verify your registered email to invalidate the old authenticator and create a new QR code.
            </p>
            <p className="erp-fg-neutral m-0">
              The old authenticator stays active until email verification succeeds.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <ErpButton roleVariant="secondary" size="sm" onClick={onClose}>
                Use Authenticator Code
              </ErpButton>
              <ErpButton roleVariant="warning" size="sm" icon="email" disabled={busy || !loginChallengeId} onClick={() => void startRecovery()}>
                {busy ? 'Sending…' : 'Lost / Changed Phone'}
              </ErpButton>
            </div>
          </>
        ) : (
          <form className="space-y-3" onSubmit={completeRecovery}>
            <FormField label="6-Digit Email Verification Code" icon="email" required htmlFor="mfa-rec-otp">
              <ErpInput
                id="mfa-rec-otp"
                inputMode="numeric"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
                placeholder="123456"
              />
            </FormField>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="secondary" size="sm" onClick={onClose}>
                Cancel
              </ErpButton>
              <ErpButton type="submit" roleVariant="approve" size="sm" icon="security" disabled={busy}>
                {busy ? 'Verifying…' : 'Verify Email & Reset'}
              </ErpButton>
            </div>
          </form>
        )}
      </div>
    </ModalFrame>
  );
}

export function ForcedPasswordChangeModal({
  open,
  userId,
  initialTempPassword,
  onSuccess,
  onCancel,
}: {
  open: boolean;
  userId: number;
  initialTempPassword: string;
  onSuccess: (newPassword: string) => void;
  onCancel: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState(initialTempPassword);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!currentPassword.trim()) {
      setErr('Current temporary password is required.');
      return;
    }
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setErr('Password must be at least 8 characters and contain letters and numbers.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErr('New passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await changeOwnPassword(userId, currentPassword, newPassword);
      if (res.success) {
        onSuccess(newPassword);
      } else {
        setErr(res.message ?? 'Password update failed.');
      }
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'Password update failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame
      open={open}
      title="Set Your Permanent Password"
      subtitle="Temporary credentials active — update your password before entering ERP"
      icon="security"
      size="sm"
      onClose={onCancel}
    >
      <form className="space-y-3" onSubmit={submit}>
        <p className="text-xs erp-fg-neutral m-0">
          You cannot reuse this temporary password or any of your last 3 previous passwords.
        </p>
        <FormField label="Current Temporary Password" icon="lock" required htmlFor="fp-curr">
          <ErpInput id="fp-curr" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
        </FormField>
        <FormField label="New Password (8+ chars, letter & number)" icon="lock" required htmlFor="fp-new">
          <ErpInput id="fp-new" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        </FormField>
        <FormField label="Confirm New Password" icon="lock" required htmlFor="fp-conf">
          <ErpInput id="fp-conf" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
        </FormField>
        {err ? <div className="erp-card p-2.5 erp-tone-danger text-xs font-semibold">{err}</div> : null}
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="secondary" size="sm" onClick={onCancel}>
            Cancel
          </ErpButton>
          <ErpButton type="submit" roleVariant="save" size="sm" icon="save" disabled={busy}>
            {busy ? 'Updating…' : 'Set Password & Enter ERP'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}

export function PrimaryAdminBootstrapModal({
  open,
  licenseCompanyName,
  onCreated,
  onClose,
}: {
  open: boolean;
  licenseCompanyName?: string;
  onCreated: (username: string) => void;
  onClose: () => void;
}) {
  const brand = loadCachedBrandSnapshot();
  const [adminName, setAdminName] = useState('');
  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminEmail, setAdminEmail] = useState(brand.email);
  const [adminPhone, setAdminPhone] = useState(brand.phone);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!adminName.trim()) {
      setErr('Administrator full name is required.');
      return;
    }
    if (!adminUsername.trim()) {
      setErr('Administrator username is required.');
      return;
    }
    if (!adminEmail.trim().includes('@')) {
      setErr('A valid administrator email address is required.');
      return;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setErr('Password must be at least 8 characters with at least one letter and one number.');
      return;
    }
    if (password !== confirm) {
      setErr('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      await bootstrapPrimaryAdmin({
        companyName: brand.companyName || licenseCompanyName || 'Registered Company',
        phone: brand.phone,
        companyEmail: brand.email,
        gstin: brand.gstin,
        address: brand.address,
        adminName: adminName.trim(),
        adminUsername: adminUsername.trim(),
        adminEmail: adminEmail.trim(),
        adminPassword: password,
        adminPhone: adminPhone.trim(),
      });
      onCreated(adminUsername.trim());
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'Could not create administrator account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame
      open={open}
      title="Create Primary Administrator"
      subtitle="Terminal license active — set up your company's first Administrator account"
      icon="security"
      size="md"
      onClose={onClose}
    >
      <form className="grid grid-cols-1 sm:grid-cols-2 gap-3" onSubmit={submit}>
        <FormField label="Full Name" icon="customer" required htmlFor="pa-name">
          <ErpInput id="pa-name" value={adminName} onChange={(e) => setAdminName(e.target.value)} placeholder="Rajesh Shah" />
        </FormField>
        <FormField label="Username" icon="key" required htmlFor="pa-user">
          <ErpInput id="pa-user" value={adminUsername} onChange={(e) => setAdminUsername(e.target.value)} />
        </FormField>
        <FormField label="Email" icon="email" required htmlFor="pa-email">
          <ErpInput id="pa-email" type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} />
        </FormField>
        <FormField label="Phone (Optional)" icon="phone" htmlFor="pa-phone">
          <ErpInput id="pa-phone" value={adminPhone} onChange={(e) => setAdminPhone(e.target.value)} />
        </FormField>
        <FormField label="Password" icon="lock" required htmlFor="pa-pass">
          <ErpInput id="pa-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="8+ chars, letter & number" />
        </FormField>
        <FormField label="Confirm Password" icon="lock" required htmlFor="pa-conf">
          <ErpInput id="pa-conf" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </FormField>
        {err ? <div className="sm:col-span-2 erp-card p-2.5 erp-tone-danger text-xs font-semibold">{err}</div> : null}
        <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
          <ErpButton roleVariant="secondary" size="sm" onClick={onClose}>
            Cancel
          </ErpButton>
          <ErpButton type="submit" roleVariant="save" size="sm" icon="security" disabled={busy}>
            {busy ? 'Creating…' : 'Create Admin & Unlock'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}

export function LicenseActivationModal({
  open,
  license,
  onRefreshed,
  onClose,
}: {
  open: boolean;
  license: LicenseStatusDto | null;
  onRefreshed: () => void;
  onClose: () => void;
}) {
  const [licenseKey, setLicenseKey] = useState('');
  const [selectedFileName, setSelectedFileName] = useState('No file selected');
  const [catalog, setCatalog] = useState<LicenseCatalogDto | null>(null);
  const [selectedPlanKey, setSelectedPlanKey] = useState('');
  const [upiPayload, setUpiPayload] = useState<LicenseUpiPayloadDto | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [utrContactPerson, setUtrContactPerson] = useState('');
  const [utrPhone, setUtrPhone] = useState('');
  const [utrEmail, setUtrEmail] = useState('');
  const [utrReference, setUtrReference] = useState('');
  const [copiedKey, setCopiedKey] = useState<'MACHINE' | 'COMPANY' | 'UPI' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const plans = catalog?.plans ?? [];
  const activePlan =
    plans.find((p, idx) => String(p.code ?? p.tier ?? idx) === selectedPlanKey) ?? plans[0] ?? null;
  const planAmount = Number(activePlan?.annualFee ?? 0) > 0 ? Number(activePlan?.annualFee).toFixed(2) : '';
  const machineId = license?.machineId ?? license?.currentMachineId ?? '';
  const companyCode = license?.companyCode ?? '';

  useEffect(() => {
    if (!open) return;
    let active = true;
    void fetchLicenseCatalog()
      .then((data) => {
        if (!active) return;
        setCatalog(data);
        const first = data.plans?.[0];
        if (first) setSelectedPlanKey(String(first.code ?? first.tier ?? 0));
      })
      .catch(() => {
        if (active) setCatalog(null);
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !planAmount) {
      setUpiPayload(null);
      return;
    }
    let active = true;
    setQrFailed(false);
    void fetchLicenseUpiPayload(planAmount)
      .then((p) => {
        if (active) setUpiPayload(p);
      })
      .catch(() => {
        if (active) setUpiPayload(null);
      });
    return () => {
      active = false;
    };
  }, [open, planAmount]);

  const copyValue = (kind: 'MACHINE' | 'COMPANY' | 'UPI', val: string) => {
    if (!val) return;
    void navigator.clipboard?.writeText(val);
    setCopiedKey(kind);
    window.setTimeout(() => setCopiedKey((cur) => (cur === kind ? null : cur)), 1800);
  };

  const parseActivationPayload = (raw: string): Record<string, unknown> => {
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('Paste a signed .jlic / .json license payload to activate.');
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('Backend requires a full signed JSON license payload (.jlic / .json) containing licenseKey and signature.');
    }
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Invalid license JSON object.');
    }
    const obj = parsed as Record<string, unknown>;
    if (!obj.licenseKey && !obj.license_payload_enc) {
      throw new Error('License JSON is missing licenseKey.');
    }
    if (!obj.signature) {
      throw new Error('License JSON is missing cryptographic signature.');
    }
    return obj;
  };

  const handleActivate = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    let payload: Record<string, unknown>;
    try {
      payload = parseActivationPayload(licenseKey);
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Invalid license payload.');
      return;
    }
    setBusy(true);
    try {
      await activateLicenseKey(payload);
      setMsg('License activated successfully.');
      setLicenseKey('');
      setSelectedFileName('No file selected');
      onRefreshed();
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'License activation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitUtr = async () => {
    setErr(null);
    setMsg(null);
    if (!utrContactPerson.trim()) {
      setErr('Contact person name is required to submit payment proof.');
      return;
    }
    if (!/^\d{12}$/.test(utrReference.trim())) {
      setErr('Enter a valid 12-digit UPI UTR / Transaction Reference Number.');
      return;
    }
    setBusy(true);
    try {
      const resp = await submitLicenseLead({
        machineId,
        companyName: license?.companyName || utrContactPerson.trim(),
        contactPerson: utrContactPerson.trim(),
        phone: utrPhone.trim(),
        email: utrEmail.trim(),
        requestedTier: activePlan?.tier ?? activePlan?.code ?? 'STANDARD',
        utrReference: utrReference.trim(),
        paymentAmount: planAmount ? Number(planAmount) : undefined,
      });
      setMsg(resp.message || 'UTR submitted for Super Admin review. Click Sync Cloud License once approved.');
      setUtrReference('');
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'Could not submit UTR proof.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloudRefresh = async () => {
    setErr(null);
    setMsg(null);
    setBusy(true);
    try {
      const resp = await refreshLicenseFromCloud();
      setMsg(String(resp.message ?? 'Synced latest license status from cloud.'));
      onRefreshed();
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'Cloud refresh failed.');
    } finally {
      setBusy(false);
    }
  };

  const leadSubject = encodeURIComponent(`License Renewal / Activation — ${license?.companyName ?? 'ERP Terminal'}`);
  const leadBody = encodeURIComponent(`Hello Support,\n\nPlease issue/renew license for:\nCompany: ${license?.companyName ?? '—'}\nCompany Code: ${companyCode || '—'}\nTerminal Machine ID: ${machineId || '—'}\nRequested Plan: ${activePlan?.displayName ?? activePlan?.name ?? activePlan?.tier ?? '—'}\n`);
  const supportEmail = catalog?.supportEmail ?? '';
  const supportPhone = (catalog?.supportPhone ?? '').replace(/\D/g, '');
  const formattedValidUntil = license?.validUntil ? formatBusinessDate(license.validUntil) : '—';

  return (
    <ModalFrame
      open={open}
      title="Terminal License & Machine Activation"
      subtitle="Verify active plan, seat allocation, renew via UPI QR, or apply a signed license key"
      icon="security"
      size="workspace"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        {err ? <div className="erp-card p-2.5 erp-tone-danger font-semibold">{err}</div> : null}
        {msg ? <div className="erp-card p-2.5 erp-tone-success font-semibold">{msg}</div> : null}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left Card: Guided 3-Step Direct UPI QR Renewal */}
          <div className="lg:col-span-5 erp-card p-4 space-y-3">
            <div className="text-center space-y-1">
              <div className="font-extrabold text-sm erp-fg-primary">Step 1 · Instant Renewal via UPI</div>
              <div className="erp-fg-neutral">Select plan, scan QR with any UPI app, and submit 12-digit UTR proof</div>
            </div>

            <FormField label="Subscription Plan" icon="layers" htmlFor="lic-plan">
              <ErpSelect
                id="lic-plan"
                value={selectedPlanKey}
                onChange={(e) => setSelectedPlanKey(e.target.value)}
                disabled={plans.length === 0}
              >
                {plans.length === 0 ? (
                  <option value="">No plans published yet</option>
                ) : (
                  plans.map((p, idx) => {
                    const key = String(p.code ?? p.tier ?? idx);
                    const lbl = p.displayName ?? p.name ?? p.tier ?? key;
                    return (
                      <option key={key} value={key}>
                        {lbl}{p.annualFee ? ` — ${formatInr(p.annualFee)}` : ''}
                      </option>
                    );
                  })
                )}
              </ErpSelect>
            </FormField>
            {activePlan ? (
              <div className="erp-field-hint text-center">
                Seats: <strong>{activePlan.maxUsers ?? '—'}</strong> · Validity: <strong>{activePlan.validityDays ?? 365} days</strong>
              </div>
            ) : null}

            <div className="license-qr-box">
              {planAmount && upiPayload?.upiUri && !qrFailed ? (
                <img
                  src={`/api/license/upi-qr-image?amount=${encodeURIComponent(planAmount)}`}
                  alt="UPI Renewal QR"
                  className="license-qr-img"
                  onError={() => setQrFailed(true)}
                />
              ) : (
                <span className="erp-fg-neutral text-center px-3">
                  {upiPayload?.vpa ? 'QR unavailable — copy UPI string below' : 'UPI QR pending plan / VPA configuration'}
                </span>
              )}
            </div>

            <div className="text-center space-y-0.5">
              <div className="font-extrabold text-base erp-mono erp-fg-success">
                {planAmount ? formatInr(Number(planAmount)) : '—'}
              </div>
              <div className="erp-fg-neutral erp-mono">
                {upiPayload?.vpa ? `${upiPayload.payeeName ? `${upiPayload.payeeName} · ` : ''}${upiPayload.vpa}` : catalog?.upiVpa || 'UPI VPA not configured'}
              </div>
            </div>

            <ErpButton
              roleVariant="secondary"
              size="sm"
              icon="duplicate"
              className="w-full"
              disabled={!upiPayload?.upiUri}
              onClick={() => copyValue('UPI', upiPayload?.upiUri ?? '')}
            >
              {copiedKey === 'UPI' ? 'Copied UPI String!' : 'Copy UPI Payment String'}
            </ErpButton>

            <div className="pt-2 border-t space-y-2.5">
              <div className="font-bold erp-fg-indigo">Step 2 · Billing &amp; Payment Proof Details</div>
              <FormField label="Contact Person" icon="customer" required htmlFor="utr-contact">
                <ErpInput id="utr-contact" value={utrContactPerson} placeholder="Contact person name (for certificate)" onChange={(e) => setUtrContactPerson(e.target.value)} />
              </FormField>
              <FormField label="WhatsApp Number (Optional)" icon="phone" htmlFor="utr-phone">
                <ErpInput id="utr-phone" value={utrPhone} placeholder="10-digit WhatsApp number" onChange={(e) => setUtrPhone(e.target.value)} />
              </FormField>
              <FormField label="Email for Certificate (.jlic) (Optional)" icon="email" htmlFor="utr-email">
                <ErpInput id="utr-email" type="email" value={utrEmail} placeholder="billing@company.com" onChange={(e) => setUtrEmail(e.target.value)} />
              </FormField>
              <FormField label="12-Digit UTR / Transaction Ref No." icon="key" required htmlFor="utr-ref">
                <div className="flex gap-2">
                  <ErpInput id="utr-ref" value={utrReference} placeholder="Enter 12-digit UPI UTR / Ref No." onChange={(e) => setUtrReference(e.target.value)} />
                  <ErpButton roleVariant="primary" size="sm" icon="save" disabled={busy} onClick={() => void handleSubmitUtr()}>
                    Submit UTR
                  </ErpButton>
                </div>
              </FormField>
              <div className="erp-field-hint text-center">
                Step 3 · After Super Admin verification, click Sync Cloud License on the right to pull your signed key automatically.
              </div>
            </div>
          </div>

          {/* Right Card: Workstation Telemetry, KPI Summary & 1-Click Activation */}
          <div className="lg:col-span-7 erp-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-extrabold text-sm">Machine Hardware &amp; License Status</div>
              <StatusBadge status={license?.status ?? 'UNKNOWN'} tone={license?.status === 'ACTIVE' ? 'success' : 'warning'} />
            </div>

            <KpiCardRow
              items={[
                { id: 'st', label: 'Subscription Status', value: license?.status ?? 'UNKNOWN', icon: 'security', tone: license?.status === 'ACTIVE' ? 'success' : 'warning' },
                { id: 'vu', label: 'Valid Until', value: formattedValidUntil, icon: 'calendar', tone: 'primary' },
                { id: 'dr', label: 'Days Remaining', value: license?.daysRemaining !== undefined ? String(license.daysRemaining) : '—', icon: 'clock', tone: 'purple' },
                { id: 'qt', label: 'Workstation Quota', value: license?.maxUsers !== undefined ? String(license.maxUsers) : '—', icon: 'customer', tone: 'orange' },
              ]}
            />

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-8 erp-card p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold erp-fg-primary">Local Workstation ID</span>
                  <ErpButton roleVariant="secondary" size="sm" icon="duplicate" disabled={!machineId} onClick={() => copyValue('MACHINE', machineId)}>
                    {copiedKey === 'MACHINE' ? 'Copied!' : 'Copy ID'}
                  </ErpButton>
                </div>
                <div className="erp-mono font-bold break-all">{machineId || '—'}</div>
              </div>
              <div className="sm:col-span-4 erp-card p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold erp-fg-indigo">Company Code</span>
                  <ErpButton roleVariant="secondary" size="sm" icon="duplicate" disabled={!companyCode} onClick={() => copyValue('COMPANY', companyCode)}>
                    {copiedKey === 'COMPANY' ? 'Copied!' : 'Copy'}
                  </ErpButton>
                </div>
                <div className="erp-mono font-bold break-all">{companyCode || 'Assigned on approval'}</div>
              </div>
            </div>

            <div className="erp-card p-3 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
              <div><span className="erp-fg-neutral">Company Name: </span><strong>{license?.companyName ?? '—'}</strong></div>
              <div><span className="erp-fg-neutral">Active Plan Tier: </span><strong>{license?.tier ?? '—'}</strong></div>
              <div className="sm:col-span-2"><span className="erp-fg-neutral">License Key: </span><span className="erp-mono break-all">{license?.licenseKey ?? '—'}</span></div>
              <div><span className="erp-fg-neutral">Connection &amp; Storage: </span><strong>Cloud Web Portal (HTTPS)</strong></div>
              <div><span className="erp-fg-neutral">Server Host: </span><span className="erp-mono">{window.location.host}</span></div>
              <div><span className="erp-fg-neutral">Valid Until: </span><strong className="erp-mono">{formattedValidUntil}</strong></div>
              <div><span className="erp-fg-neutral">Days Remaining: </span><strong>{license?.daysRemaining !== undefined ? license.daysRemaining : '—'}</strong></div>
              <div className="sm:col-span-2"><span className="erp-fg-neutral">Licensed Modules: </span><span>{license?.features || 'All subscribed modules active'}</span></div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <ErpButton
                roleVariant="primary"
                size="sm"
                icon="email"
                onClick={() => window.open(`mailto:${supportEmail}?subject=${leadSubject}&body=${leadBody}`, '_blank', 'noopener')}
              >
                Send Machine ID via Email
              </ErpButton>
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="whatsapp"
                disabled={!supportPhone}
                onClick={() => window.open(`https://wa.me/${supportPhone}?text=${leadBody}`, '_blank', 'noopener')}
              >
                Send via WhatsApp
              </ErpButton>
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="refresh"
                disabled={busy}
                onClick={() => void handleCloudRefresh()}
              >
                Sync Cloud License
              </ErpButton>
              <ErpButton
                roleVariant="secondary"
                size="sm"
                icon="security"
                disabled={busy}
                onClick={() => setMsg('Use "Manual / Offline Activation" below to upload your signed .jlic / .json file.')}
              >
                Activate Locally
              </ErpButton>
            </div>

            <form className="pt-2 border-t space-y-2.5" onSubmit={handleActivate}>
              <div className="font-bold">Manual / Offline Activation</div>
              <FormField label="Load signed license file (.jlic, .lic, or .json)" icon="import" htmlFor="lic-file" hint={selectedFileName}>
                <ErpInput
                  id="lic-file"
                  type="file"
                  accept=".jlic,.lic,.json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setSelectedFileName(file.name);
                    file.text().then((txt) => setLicenseKey(txt)).catch(() => setErr('Could not read file.'));
                  }}
                />
              </FormField>
              <FormField label="Or paste signed license JSON payload (licenseKey & signature)" icon="key" htmlFor="lic-key">
                <ErpTextarea
                  id="lic-key"
                  rows={3}
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value)}
                  placeholder='{"licenseKey":"...","signature":"..."}'
                />
              </FormField>
              <div className="flex flex-wrap justify-end gap-2">
                <ErpButton roleVariant="secondary" size="sm" onClick={onClose}>
                  Close
                </ErpButton>
                <ErpButton type="submit" roleVariant="save" size="sm" icon="security" disabled={busy}>
                  {busy ? 'Activating…' : 'Apply & Activate License'}
                </ErpButton>
              </div>
            </form>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}

export function PreAuthAiHelpModal({
  open,
  context,
  initialPrompt,
  onClose,
}: {
  open: boolean;
  context: {
    ticketId?: string;
    identity?: string;
    lockStatusToken?: string;
    registrationId?: number | null;
    registrationStatusToken?: string;
    errors?: string[];
  };
  initialPrompt?: string;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState(initialPrompt ?? '');
  const [reply, setReply] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ask = async (e: FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setErr(null);
    setBusy(true);
    try {
      const res = await sendPreAuthAiChat({ message: question.trim(), ...context });
      setReply(res.reply ?? res.answer ?? res.message ?? 'No response returned.');
    } catch (ex) {
      setErr(ex instanceof ErpApiError ? ex.message : 'Unable to reach Jasvi AI Help right now.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalFrame
      open={open}
      title="Jasvi AI Help & Ticket Tracker"
      subtitle="Ask about sign-in, Passlock tickets, registration approval, or MFA recovery"
      icon="ai"
      size="md"
      onClose={onClose}
    >
      <form className="space-y-3 text-xs" onSubmit={ask}>
        {context.ticketId ? <StatusBadge status={`Ticket #${context.ticketId}`} tone="danger" /> : null}
        <FormField label="How can Jasvi AI help?" icon="ai" htmlFor="preauth-ai-q">
          <ErpTextarea
            id="preauth-ai-q"
            rows={3}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. Check my lockout ticket status or explain how to unlock my account"
          />
        </FormField>
        {err ? <div className="erp-card p-2.5 erp-tone-danger font-semibold">{err}</div> : null}
        {reply ? <div className="erp-card p-3 erp-tone-info whitespace-pre-wrap">{reply}</div> : null}
        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="secondary" size="sm" onClick={onClose}>
            Close
          </ErpButton>
          <ErpButton type="submit" roleVariant="primary" size="sm" icon="send" disabled={busy}>
            {busy ? 'Checking…' : 'Ask Jasvi AI'}
          </ErpButton>
        </div>
      </form>
    </ModalFrame>
  );
}
