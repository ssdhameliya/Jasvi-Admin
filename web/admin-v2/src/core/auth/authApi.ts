import { apiRequest } from '../api/httpClient';
import type { AuthSession } from './permissions';

export interface LoginUserPayload {
  id?: number;
  username?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  role?: string;
  roleId?: number | null;
  active?: boolean;
  department?: string;
  branch?: string;
  accessLevel?: string;
  locked?: boolean;
  mfaEnabled?: boolean;
  forcePasswordChange?: boolean;
  avatarData?: string;
  companyName?: string;
  companyCode?: string;
}

export interface LoginResponseDto {
  success: boolean;
  user?: LoginUserPayload | null;
  message?: string | null;
  accessToken?: string | null;
  expiresAt?: string | null;
  mfaRequired?: boolean;
  challengeId?: string | null;
  maskedDestination?: string | null;
  incidentTicketId?: string | null;
  lockStatusToken?: string | null;
  pendingRegistrationId?: number | null;
  pendingRegistrationStatus?: string | null;
  pendingRegistrationStatusToken?: string | null;
  pendingRegistrationUsername?: string | null;
  pendingRegistrationFullName?: string | null;
  pendingRegistrationEmail?: string | null;
  pendingRegistrationRole?: string | null;
  pendingRegistrationRejectionReason?: string | null;
  pendingRegistrationSubmittedAt?: string | null;
  pendingRegistrationReviewedAt?: string | null;
}

export interface LoginMfaEnrollmentResponseDto {
  success: boolean;
  challengeId?: string | null;
  manualSecret?: string | null;
  provisioningUri?: string | null;
  message?: string | null;
}

export interface LoginMfaChallengeResponseDto {
  success: boolean;
  challengeId?: string | null;
  message?: string | null;
  maskedDestination?: string | null;
}

export interface RoleOptionDto {
  code: string;
  displayName: string;
}

export interface CaptchaResponseDto {
  challengeId: string;
  question?: string;
  expiresIn?: string;
  imageBase64?: string;
}

export interface ChallengeResponseDto {
  success: boolean;
  challengeId?: string | null;
  message?: string | null;
  totpRequired?: boolean;
}

export interface CompanyResolutionDto {
  found: boolean;
  companyCode?: string;
  companyName?: string;
  deploymentMode?: string;
  remoteUrl?: string;
  codeRequired?: boolean;
  message?: string;
}

export interface RegistrationMfaSetupDto {
  success: boolean;
  registrationId?: number;
  manualSecret?: string;
  provisioningUri?: string;
  message?: string;
  enrollmentToken?: string;
}

export interface OperationResponseDto {
  success: boolean;
  message?: string;
  incidentTicketId?: string | null;
  statusToken?: string | null;
  adminAlertsDispatched?: boolean;
  submittedAt?: string | null;
}

export interface RegistrationStatusDto {
  found: boolean;
  registrationId: number;
  status: string;
  username?: string;
  fullName?: string;
  requestedRole?: string;
  assignedRole?: string;
  mfaRequirement?: string;
  rejectionReason?: string;
  adminAlertsDispatched?: boolean;
  submittedAt?: string;
  reviewedAt?: string;
  companyName?: string;
  companyCode?: string;
  notifiedAdmins?: string;
}

export interface RegistrationReceipt {
  registrationId: number;
  status: string;
  statusToken: string;
  username: string;
  fullName: string;
  email: string;
  requestedRole: string;
  rejectionReason: string;
  submittedAt: string;
  reviewedAt: string;
  adminAlertsDispatched: boolean;
}

export interface AccountStatusDto {
  exists: boolean;
  locked: boolean;
  lockReason?: string;
  username?: string;
  lastPasswordResetUtc?: string;
  ticketId?: string;
  forcePasswordChange?: boolean;
}

export interface SetupStatusDto {
  required?: boolean;
  userCount?: number;
  adminCount?: number;
  workspaceInitialized?: boolean;
  requiresWorkspaceSetup?: boolean;
  requiresAdminSetup?: boolean;
}

export interface LicenseStatusDto {
  status?: string;
  licenseKey?: string;
  companyName?: string;
  companyCode?: string;
  machineId?: string;
  currentMachineId?: string;
  tier?: string;
  maxUsers?: number;
  validUntil?: string;
  daysRemaining?: number;
  isWriteAllowed?: boolean;
  writeAllowed?: boolean;
  message?: string;
  features?: string | string[];
}

/** Exact server shape: List<AuthDtos.EffectivePermission> */
export interface EffectivePermissionEntry {
  module?: string;
  action?: string;
  description?: string;
}

const TOKEN_STORAGE_KEY = 'jasvi.admin.v2.token';
const USER_STORAGE_KEY = 'jasvi.admin.v2.user';
const REG_RECEIPT_KEY = 'jasvi.admin.v2.pendingRegistration';
const REMEMBER_STANDARD_KEY = 'jasvi.admin.v2.remember.standard';
const REMEMBER_OWNER_KEY = 'jasvi.admin.v2.remember.owner';

export type RememberSlot = 'STANDARD' | 'OWNER';

export interface RememberedSlotData {
  remember: boolean;
  identity: string;
  role: string;
}

const WEB_MACHINE_ID_KEY = 'jasvi.admin.v2.webMachineId';

export function getOrCreateWebMachineId(): string {
  try {
    const existing = window.localStorage.getItem(WEB_MACHINE_ID_KEY);
    if (existing && /^WEB-[A-F0-9]{12}$/.test(existing)) return existing;
    const bytes = new Uint8Array(6);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
    const id = `WEB-${hex}`;
    window.localStorage.setItem(WEB_MACHINE_ID_KEY, id);
    return id;
  } catch {
    return 'WEB-000000000000';
  }
}

export function webClientHeaders(): Record<string, string> {
  return {
    'X-Client-Platform': 'WEB',
    'X-Machine-Id': getOrCreateWebMachineId(),
  };
}

export async function sendSessionHeartbeat(): Promise<void> {
  try {
    await apiRequest('/api/auth/session/heartbeat', {
      method: 'POST',
      headers: webClientHeaders(),
    });
  } catch {
    // Mid-session revocation is handled globally by httpClient on 403 WEB_ACCESS_REVOKED_MID_SESSION
  }
}

export function normalizeRoleCode(role?: string | null): string {
  if (!role) return '';
  return role.trim().toUpperCase().replace(/\s+/g, '_');
}

export function isLicenseWriteAllowed(status: LicenseStatusDto | null): boolean {
  if (!status) return false;
  if (typeof status.isWriteAllowed === 'boolean') return status.isWriteAllowed;
  if (typeof status.writeAllowed === 'boolean') return status.writeAllowed;
  const s = (status.status ?? '').toUpperCase();
  return s === 'ACTIVE' || s === 'TRIAL' || s === 'GRACE' || s === 'LICENSED';
}

export function getStoredToken(): string | null {
  try {
    return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      window.sessionStorage.removeItem(USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

export function getStoredUser(): LoginUserPayload | null {
  try {
    const raw = window.sessionStorage.getItem(USER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LoginUserPayload) : null;
  } catch {
    return null;
  }
}

export function setStoredUser(user: LoginUserPayload | null | undefined): void {
  try {
    if (user) {
      window.sessionStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.sessionStorage.removeItem(USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage unavailability
  }
}

/** Browser-safe Remember Me: stores identity + role only (never plaintext passwords). */
export function loadRememberedSlot(slot: RememberSlot): RememberedSlotData {
  try {
    const raw = window.localStorage.getItem(slot === 'OWNER' ? REMEMBER_OWNER_KEY : REMEMBER_STANDARD_KEY);
    if (!raw) return { remember: false, identity: '', role: slot === 'OWNER' ? 'SUPER_ADMIN' : 'ADMIN' };
    const parsed = JSON.parse(raw) as Partial<RememberedSlotData>;
    return {
      remember: Boolean(parsed.remember),
      identity: typeof parsed.identity === 'string' ? parsed.identity : '',
      role: typeof parsed.role === 'string' && parsed.role ? parsed.role : slot === 'OWNER' ? 'SUPER_ADMIN' : 'ADMIN',
    };
  } catch {
    return { remember: false, identity: '', role: slot === 'OWNER' ? 'SUPER_ADMIN' : 'ADMIN' };
  }
}

export function saveRememberedSlot(slot: RememberSlot, remember: boolean, identity: string, role: string): void {
  const key = slot === 'OWNER' ? REMEMBER_OWNER_KEY : REMEMBER_STANDARD_KEY;
  try {
    if (!remember) {
      window.localStorage.removeItem(key);
      return;
    }
    const payload: RememberedSlotData = {
      remember: true,
      identity: identity.trim(),
      role: slot === 'OWNER' ? 'SUPER_ADMIN' : normalizeRoleCode(role) || 'ADMIN',
    };
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage unavailability
  }
}

export function savePendingRegistrationReceipt(receipt: RegistrationReceipt): void {
  if (receipt.registrationId <= 0 || !receipt.statusToken) return;
  try {
    window.localStorage.setItem(REG_RECEIPT_KEY, JSON.stringify(receipt));
  } catch {
    // Ignore storage unavailability
  }
}

export function loadPendingRegistrationReceipt(): RegistrationReceipt | null {
  try {
    const raw = window.localStorage.getItem(REG_RECEIPT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RegistrationReceipt>;
    if (!parsed.registrationId || !parsed.statusToken) return null;
    return {
      registrationId: parsed.registrationId,
      status: parsed.status ?? 'PENDING_ADMIN_APPROVAL',
      statusToken: parsed.statusToken,
      username: parsed.username ?? '',
      fullName: parsed.fullName ?? '',
      email: parsed.email ?? '',
      requestedRole: parsed.requestedRole ?? '',
      rejectionReason: parsed.rejectionReason ?? '',
      submittedAt: parsed.submittedAt ?? '',
      reviewedAt: parsed.reviewedAt ?? '',
      adminAlertsDispatched: Boolean(parsed.adminAlertsDispatched),
    };
  } catch {
    return null;
  }
}

export function clearPendingRegistrationReceipt(): void {
  try {
    window.localStorage.removeItem(REG_RECEIPT_KEY);
  } catch {
    // Ignore storage unavailability
  }
}

/** Parses real v12.0.24 EffectivePermission[] into "MODULE.ACTION" keys */
export function parseEffectivePermissionsPayload(payload: unknown): Set<string> {
  const perms = new Set<string>();
  if (Array.isArray(payload)) {
    for (const item of payload) {
      if (typeof item === 'string' && item.trim()) {
        perms.add(item.trim().toUpperCase());
      } else if (item && typeof item === 'object') {
        const entry = item as EffectivePermissionEntry;
        if (entry.module && entry.action) {
          perms.add(`${entry.module.toUpperCase()}.${entry.action.toUpperCase()}`);
        }
      }
    }
  }
  return perms;
}

export async function loginWithPassword(identity: string, password: string): Promise<LoginResponseDto> {
  const res = await apiRequest<LoginResponseDto>('/api/auth/login', {
    method: 'POST',
    headers: webClientHeaders(),
    body: { identity: identity.trim(), password },
  });
  return res.data;
}

export async function completeLoginMfa(challengeId: string, otp: string): Promise<LoginResponseDto> {
  const res = await apiRequest<LoginResponseDto>('/api/auth/login/mfa/complete', {
    method: 'POST',
    headers: webClientHeaders(),
    body: { challengeId, otp: otp.trim() },
  });
  return res.data;
}

export async function fetchLoginMfaEnrollment(challengeId: string): Promise<LoginMfaEnrollmentResponseDto> {
  const res = await apiRequest<LoginMfaEnrollmentResponseDto>('/api/auth/login/mfa/enrollment', {
    method: 'POST',
    body: { challengeId },
  });
  return res.data;
}

export async function resendLoginMfa(challengeId: string): Promise<LoginMfaChallengeResponseDto> {
  const res = await apiRequest<LoginMfaChallengeResponseDto>('/api/auth/login/mfa/resend', {
    method: 'POST',
    body: { challengeId },
  });
  return res.data;
}

export async function requestLoginMfaRecovery(challengeId: string): Promise<LoginMfaChallengeResponseDto> {
  const res = await apiRequest<LoginMfaChallengeResponseDto>('/api/auth/login/mfa/recovery/request', {
    method: 'POST',
    body: { challengeId },
  });
  return res.data;
}

export async function completeLoginMfaRecovery(
  loginChallengeId: string,
  recoveryChallengeId: string,
  otp: string
): Promise<LoginMfaEnrollmentResponseDto> {
  const res = await apiRequest<LoginMfaEnrollmentResponseDto>('/api/auth/login/mfa/recovery/complete', {
    method: 'POST',
    body: { loginChallengeId, recoveryChallengeId, otp: otp.trim() },
  });
  return res.data;
}

export async function fetchLoginRoles(): Promise<RoleOptionDto[]> {
  const res = await apiRequest<RoleOptionDto[]>('/api/auth/login-roles');
  return Array.isArray(res.data) ? res.data : [];
}

export async function fetchRegistrationRoles(): Promise<RoleOptionDto[]> {
  const res = await apiRequest<RoleOptionDto[]>('/api/auth/registration-roles');
  return Array.isArray(res.data) ? res.data : [];
}

export async function resolveRegistrationCompany(code?: string): Promise<CompanyResolutionDto> {
  const qs = code && code.trim() ? `?code=${encodeURIComponent(code.trim())}` : '';
  const res = await apiRequest<CompanyResolutionDto>(`/api/auth/registration/resolve-company${qs}`);
  return res.data;
}

export async function fetchAuthCaptcha(kind: 'registration' | 'password-reset' = 'registration'): Promise<CaptchaResponseDto> {
  const path = kind === 'password-reset' ? '/api/auth/password-reset/captcha' : '/api/auth/registration/captcha';
  const res = await apiRequest<CaptchaResponseDto>(path);
  return res.data;
}

export async function requestRegistrationOtp(payload: {
  username: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  mfaEnabled: boolean;
  captchaChallengeId: string;
  captchaAnswer: string;
  companyCode?: string;
  companyName?: string;
}): Promise<ChallengeResponseDto> {
  const res = await apiRequest<ChallengeResponseDto>('/api/auth/registration/request', {
    method: 'POST',
    body: payload,
  });
  return res.data;
}

export async function verifyRegistrationEmail(payload: {
  challengeId: string;
  otp: string;
  username: string;
  password: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  mfaEnabled: boolean;
  companyCode?: string;
  companyName?: string;
}): Promise<RegistrationMfaSetupDto> {
  const res = await apiRequest<RegistrationMfaSetupDto>('/api/auth/registration/email/verify', {
    method: 'POST',
    body: payload,
  });
  return res.data;
}

export async function completeRegistrationMfa(
  registrationId: number,
  otp: string,
  enrollmentToken?: string
): Promise<OperationResponseDto> {
  const res = await apiRequest<OperationResponseDto>('/api/auth/registration/mfa/complete', {
    method: 'POST',
    body: { registrationId, otp: otp.trim(), enrollmentToken },
  });
  return res.data;
}

export async function fetchRegistrationStatus(
  registrationId: number,
  token: string
): Promise<RegistrationStatusDto> {
  const qs = `?registrationId=${encodeURIComponent(String(registrationId))}&token=${encodeURIComponent(token)}`;
  const res = await apiRequest<RegistrationStatusDto>(`/api/auth/registration/status${qs}`);
  return res.data;
}

export async function requestPasswordResetOtp(
  identity: string,
  captchaChallengeId: string,
  captchaAnswer: string
): Promise<ChallengeResponseDto> {
  const res = await apiRequest<ChallengeResponseDto>('/api/auth/password-reset/request', {
    method: 'POST',
    body: { identity: identity.trim(), captchaChallengeId, captchaAnswer: captchaAnswer.trim() },
  });
  return res.data;
}

export async function completePasswordReset(
  challengeId: string,
  otp: string,
  totp: string,
  password: string
): Promise<OperationResponseDto> {
  const res = await apiRequest<OperationResponseDto>('/api/auth/password-reset/complete', {
    method: 'POST',
    body: { challengeId, otp: otp.trim(), totp: totp.trim(), password },
  });
  return res.data;
}

export async function changeOwnPassword(
  userId: number,
  currentPassword: string,
  password: string
): Promise<{ success: boolean; message?: string; accessToken?: string; expiresAt?: string }> {
  const res = await apiRequest<{ success: boolean; message?: string; accessToken?: string; expiresAt?: string }>(
    '/api/auth/password',
    { method: 'POST', body: { userId, currentPassword, password } }
  );
  return res.data;
}

export async function fetchAccountStatus(
  identity: string,
  token?: string | null,
  ticket?: string | null
): Promise<AccountStatusDto> {
  const params = new URLSearchParams({ identity: identity.trim() });
  if (token) params.set('token', token);
  if (ticket) params.set('ticket', ticket);
  const res = await apiRequest<AccountStatusDto>(`/api/auth/account-status?${params.toString()}`);
  return res.data;
}

export async function completeLoginNotify(userId: number): Promise<void> {
  try {
    await apiRequest('/api/auth/login-complete', { method: 'POST', body: { userId } });
  } catch {
    // Non-fatal post-login telemetry call
  }
}

export async function fetchAuthHealth(): Promise<{ status?: string; version?: string; environment?: string }> {
  const res = await apiRequest<{ status?: string; version?: string; environment?: string }>('/api/auth/health');
  return res.data;
}

export async function fetchSetupStatus(): Promise<SetupStatusDto> {
  const res = await apiRequest<SetupStatusDto>('/api/setup/status');
  return res.data;
}

export async function bootstrapPrimaryAdmin(payload: {
  companyName: string;
  phone: string;
  companyEmail: string;
  gstin: string;
  address: string;
  adminName: string;
  adminUsername: string;
  adminEmail: string;
  adminPassword: string;
  adminPhone: string;
}): Promise<OperationResponseDto> {
  const res = await apiRequest<OperationResponseDto>('/api/setup/bootstrap', { method: 'POST', body: payload });
  return res.data;
}

export async function fetchLicenseStatus(): Promise<LicenseStatusDto> {
  const res = await apiRequest<LicenseStatusDto>('/api/license/status');
  return res.data;
}

export async function activateLicenseKey(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await apiRequest<Record<string, unknown>>('/api/license/activate', { method: 'POST', body: payload });
  return res.data;
}

export async function refreshLicenseFromCloud(): Promise<Record<string, unknown>> {
  const res = await apiRequest<Record<string, unknown>>('/api/license/cloud-refresh', { method: 'POST', body: {} });
  return res.data;
}

export interface LicensePlanDto {
  code?: string;
  plan_code?: string;
  tier?: string;
  tier_code?: string;
  name?: string;
  plan_name?: string;
  displayName?: string;
  display_name?: string;
  annualFee?: number;
  annual_fee?: number;
  price_inr?: number;
  maxUsers?: number;
  max_users?: number;
  validityDays?: number;
  validity_days?: number;
  is_active?: boolean | number;
  description?: string;
}

export interface NormalizedLicensePlan {
  code: string;
  tier: string;
  displayName: string;
  priceInr: number;
  validityDays: number;
  maxUsers?: number;
}

/** 1:1 parity with Jasvi-Desktop LicenseRenewalDialogController.parseCatalogPlans */
export function normalizeLicensePlans(rawPlans?: readonly LicensePlanDto[] | null): NormalizedLicensePlan[] {
  if (!Array.isArray(rawPlans)) return [];
  const out: NormalizedLicensePlan[] = [];
  for (const m of rawPlans) {
    if (!m || typeof m !== 'object') continue;
    if (m.is_active === false || m.is_active === 0) continue;
    const tier = String(m.tier ?? m.tier_code ?? 'GOLD').trim() || 'GOLD';
    const code = String(m.plan_code ?? m.code ?? tier).trim() || tier;
    const displayName = String(m.display_name ?? m.displayName ?? m.plan_name ?? m.name ?? code).trim() || code;
    const priceRaw = Number(m.price_inr ?? m.annual_fee ?? m.annualFee ?? 0);
    const priceInr = Number.isFinite(priceRaw) && priceRaw > 0 ? priceRaw : 0;
    const daysRaw = Math.round(Number(m.validity_days ?? m.validityDays ?? 365));
    const validityDays = Number.isFinite(daysRaw) && daysRaw > 0 ? daysRaw : 365;
    const seatsRaw = m.max_users ?? m.maxUsers;
    const maxUsers = typeof seatsRaw === 'number' && Number.isFinite(seatsRaw) && seatsRaw > 0 ? seatsRaw : undefined;
    if (priceInr > 0) {
      out.push({ code, tier, displayName, priceInr, validityDays, maxUsers });
    }
  }
  return out;
}

export interface LicenseCatalogDto {
  supportPhone?: string;
  supportEmail?: string;
  upiVpa?: string;
  payeeName?: string;
  gstRate?: string | number;
  plans?: LicensePlanDto[];
}

export interface LicenseUpiPayloadDto {
  upiUri?: string;
  vpa?: string;
  payeeName?: string;
  amount?: string;
  machineId?: string;
  note?: string;
}

export async function fetchLicenseCatalog(): Promise<LicenseCatalogDto> {
  const res = await apiRequest<LicenseCatalogDto>('/api/license/catalog');
  return res.data ?? {};
}

export async function fetchLicenseUpiPayload(amount: string): Promise<LicenseUpiPayloadDto> {
  const res = await apiRequest<LicenseUpiPayloadDto>(`/api/license/upi-payload?amount=${encodeURIComponent(amount)}`);
  return res.data ?? {};
}

export async function submitLicenseLead(payload: Record<string, unknown>): Promise<{
  success?: boolean;
  message?: string;
  leadId?: number;
  status?: string;
  leadToken?: string;
}> {
  const res = await apiRequest<{
    success?: boolean;
    message?: string;
    leadId?: number;
    status?: string;
    leadToken?: string;
  }>('/api/license/self-register', { method: 'POST', body: payload });
  return res.data ?? {};
}

export async function sendPreAuthAiChat(payload: {
  message: string;
  ticketId?: string;
  identity?: string;
  lockStatusToken?: string;
  registrationId?: number | null;
  registrationStatusToken?: string;
  errors?: string[];
}): Promise<{ reply?: string; message?: string; answer?: string }> {
  const res = await apiRequest<{ reply?: string; message?: string; answer?: string }>('/api/ai/preauth/chat', {
    method: 'POST',
    body: payload,
  });
  return res.data;
}

export async function logoutSession(): Promise<void> {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST' });
  } finally {
    setStoredToken(null);
  }
}

export async function fetchPublicBranding(): Promise<Record<string, string>> {
  const res = await apiRequest<{ values?: Record<string, string> }>('/api/public/branding');
  return res.data?.values ?? {};
}

export async function fetchEffectiveSession(fallbackUser?: LoginUserPayload | null): Promise<AuthSession> {
  const user = fallbackUser ?? getStoredUser();
  if (fallbackUser) setStoredUser(fallbackUser);

  const res = await apiRequest<EffectivePermissionEntry[]>('/api/auth/effective-permissions');
  const perms = parseEffectivePermissionsPayload(res.data);

  const roleStr = normalizeRoleCode(user?.role);
  const roles = roleStr ? [roleStr.startsWith('ROLE_') ? roleStr : `ROLE_${roleStr}`] : [];

  return {
    username: user?.username ?? 'user',
    displayName: user?.fullName ?? user?.username ?? 'User',
    roles,
    permissions: perms,
  };
}
