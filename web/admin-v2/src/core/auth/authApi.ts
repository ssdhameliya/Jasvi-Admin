import { apiRequest } from '../api/httpClient';
import type { AuthSession } from './permissions';

export interface LoginUserPayload {
  id?: number;
  username?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  role?: string;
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
  pendingRegistrationStatus?: string | null;
  pendingRegistrationRejectionReason?: string | null;
}

/** Exact server shape: List<AuthDtos.EffectivePermission> */
export interface EffectivePermissionEntry {
  module?: string;
  action?: string;
  description?: string;
}

const TOKEN_STORAGE_KEY = 'jasvi.admin.v2.token';
const USER_STORAGE_KEY = 'jasvi.admin.v2.user';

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
    body: { identity: identity.trim(), password },
  });
  return res.data;
}

export async function completeLoginMfa(challengeId: string, otp: string): Promise<LoginResponseDto> {
  const res = await apiRequest<LoginResponseDto>('/api/auth/login/mfa/complete', {
    method: 'POST',
    body: { challengeId, otp: otp.trim() },
  });
  return res.data;
}

export async function resendLoginMfa(challengeId: string): Promise<{ message?: string }> {
  const res = await apiRequest<{ message?: string }>('/api/auth/login/mfa/resend', {
    method: 'POST',
    body: { challengeId },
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

export async function fetchEffectiveSession(fallbackUser?: LoginUserPayload | null): Promise<AuthSession> {
  const user = fallbackUser ?? getStoredUser();
  if (fallbackUser) setStoredUser(fallbackUser);

  const res = await apiRequest<EffectivePermissionEntry[]>('/api/auth/effective-permissions');
  const perms = parseEffectivePermissionsPayload(res.data);

  const roleStr = (user?.role ?? '').trim().toUpperCase();
  const roles = roleStr ? [roleStr.startsWith('ROLE_') ? roleStr : `ROLE_${roleStr}`] : [];

  return {
    username: user?.username ?? 'user',
    displayName: user?.fullName ?? user?.username ?? 'User',
    roles,
    permissions: perms,
  };
}
