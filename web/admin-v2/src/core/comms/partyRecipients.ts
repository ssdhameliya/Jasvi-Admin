import { apiRequest, fetchAuthenticatedBlob } from '../api/httpClient';

const EMAIL_TOKEN_RE = /^[^\s@]+@[^\s@.]+\.[^\s@]+$/;

export interface PartyContactItem {
  email?: string;
  mobile?: string;
  phone?: string;
  emailRecipient?: boolean;
  whatsappRecipient?: boolean;
}

export interface PartyCommPrefsDto {
  partyId?: number;
  defaultCc?: string;
  defaultBcc?: string;
  autoCcBccEnabled?: boolean;
  defaultWhatsappCopy?: string;
}

export interface SignatureAsset {
  fileName: string;
  base64: string;
  blobUrl: string;
  mimeType: string;
}

export function splitRecipients(raw: string): string[] {
  return raw
    .split(/[;,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function mergeCsvUnique(...sources: (string | undefined | null)[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const src of sources) {
    if (!src) continue;
    for (const token of splitRecipients(src)) {
      const k = token.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        out.push(token);
      }
    }
  }
  return out.join(', ');
}

export function validateEmailList(raw: string, required = false): { valid: boolean; list: string[]; error?: string } {
  const list = splitRecipients(raw);
  if (list.length === 0) {
    return required ? { valid: false, list, error: 'Enter at least one recipient email address.' } : { valid: true, list };
  }
  const bad = list.find((e) => !EMAIL_TOKEN_RE.test(e));
  if (bad) return { valid: false, list, error: `Invalid email address: ${bad}` };
  return { valid: true, list };
}

/**
 * 1:1 port of WhatsappTransmissionDialog.java Indian mobile normalization (10/11/12-digit rules).
 */
export function normalizeWhatsappPhone(raw: string): { ok: boolean; normalized: string; error?: string } {
  let digits = raw.replace(/\D/g, '');
  if (!digits) return { ok: false, normalized: '', error: 'Empty phone number.' };
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 11 && /^[6-9]/.test(digits)) {
    return { ok: false, normalized: digits, error: `Invalid 11-digit Indian mobile number: ${raw}` };
  }
  if (digits.length === 10) {
    digits = `91${digits}`;
  }
  if (digits.length < 10 || digits.length > 15) {
    return { ok: false, normalized: digits, error: `Phone number must be 10–15 digits: ${raw}` };
  }
  return { ok: true, normalized: digits };
}

export function validateWhatsappList(raw: string, required = true): { valid: boolean; list: string[]; error?: string } {
  const tokens = splitRecipients(raw);
  if (tokens.length === 0) {
    return required ? { valid: false, list: [], error: 'Enter at least one WhatsApp phone number.' } : { valid: true, list: [] };
  }
  const list: string[] = [];
  for (const t of tokens) {
    const res = normalizeWhatsappPhone(t);
    if (!res.ok) return { valid: false, list: [], error: res.error };
    if (!list.includes(res.normalized)) list.push(res.normalized);
  }
  return { valid: true, list };
}

export async function resolvePartyRecipients(
  partyType: 'CUSTOMER' | 'SUPPLIER',
  partyId?: number | null,
  fallbackEmail = '',
  fallbackPhone = ''
): Promise<{ emails: string; phones: string }> {
  if (!partyId || partyId <= 0) {
    return { emails: mergeCsvUnique(fallbackEmail), phones: mergeCsvUnique(fallbackPhone) };
  }
  try {
    const base = partyType === 'SUPPLIER' ? `/api/supplier-360/${partyId}/contacts` : `/api/customer-360/${partyId}/contacts`;
    const res = await apiRequest<PartyContactItem[]>(base);
    const contacts = Array.isArray(res.data) ? res.data : [];
    const eTokens = contacts.filter((c) => c.emailRecipient && c.email).map((c) => c.email ?? '');
    const pTokens = contacts.filter((c) => c.whatsappRecipient && (c.mobile || c.phone)).map((c) => c.mobile || c.phone || '');
    return {
      emails: mergeCsvUnique(fallbackEmail, ...eTokens),
      phones: mergeCsvUnique(fallbackPhone, ...pTokens),
    };
  } catch {
    return { emails: mergeCsvUnique(fallbackEmail), phones: mergeCsvUnique(fallbackPhone) };
  }
}

export async function fetchPartyCommPrefs(partyName?: string): Promise<PartyCommPrefsDto | null> {
  const clean = (partyName ?? '').trim();
  if (!clean) return null;
  try {
    const res = await apiRequest<PartyCommPrefsDto>(`/api/party-communication-prefs/lookup?name=${encodeURIComponent(clean)}`);
    return res.data ?? null;
  } catch {
    return null;
  }
}

export async function fetchSignatureAsset(
  templateKey: string,
  getSetting: (key: string, fallback?: string) => string
): Promise<SignatureAsset | null> {
  const tplAssetKey = `email.signature.${templateKey}.image`;
  const configured = getSetting(tplAssetKey, '').trim() ? tplAssetKey : 'email.signature.image';
  const rawSetting = getSetting(configured, '').trim();
  if (!rawSetting && !getSetting('email.signature.image', '').trim()) {
    return null;
  }
  try {
    const res = await fetchAuthenticatedBlob(`/api/authority/resources/BUSINESS_ASSET/${encodeURIComponent(configured)}`, 'signature.png');
    const bytes = new Uint8Array(await res.blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i] ?? 0);
    }
    return {
      fileName: res.filename || 'signature.png',
      base64: btoa(binary),
      blobUrl: res.blobUrl,
      mimeType: res.blob.type || 'image/png',
    };
  } catch {
    return null;
  }
}

export async function logCommunicationAudit(payload: {
  entityType: string;
  entityId: number;
  channel: 'EMAIL' | 'WHATSAPP';
  recipient: string;
  subject: string;
  status: 'SENT' | 'FAILED';
  errorMessage?: string;
  createdBy?: string;
}): Promise<void> {
  try {
    await apiRequest('/api/support/communications', {
      method: 'POST',
      body: payload,
    });
  } catch {
    // Audit logging must not mask delivery results
  }
}
