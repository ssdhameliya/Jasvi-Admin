/**
 * Official 15-character Indian GSTIN validation with Modulo-36 checksum,
 * matching Jasvi-Desktop GstinValidator.java.
 */

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_FORMAT_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export interface GstinValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export function validateGstin(raw: string): GstinValidationResult {
  const normalized = raw.trim().toUpperCase();
  if (!GSTIN_FORMAT_RE.test(normalized)) {
    return { valid: false, normalized, error: 'GSTIN must match the 15-character statutory format.' };
  }
  const stateCode = Number(normalized.slice(0, 2));
  if (!Number.isFinite(stateCode) || stateCode < 1 || stateCode > 38) {
    return { valid: false, normalized, error: 'GSTIN state code must be between 01 and 38.' };
  }
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const code = CHARS.indexOf(normalized[i] ?? '');
    if (code < 0) {
      return { valid: false, normalized, error: 'GSTIN contains an invalid character.' };
    }
    const factor = i % 2 === 0 ? 1 : 2;
    const product = code * factor;
    sum += Math.floor(product / 36) + (product % 36);
  }
  const checkCode = (36 - (sum % 36)) % 36;
  const expected = CHARS[checkCode];
  if (normalized[14] !== expected) {
    return { valid: false, normalized, error: `Invalid GSTIN checksum (expected ${expected}).` };
  }
  return { valid: true, normalized };
}
