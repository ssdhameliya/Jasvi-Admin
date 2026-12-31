/**
 * Official 15-character Indian GSTIN validation with Modulo-36 checksum,
 * matching Jasvi-Desktop GstinValidator.java.
 */

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_FORMAT_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const STATE_NAMES: Record<string, string> = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '25': 'Daman & Diu', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra',
  '28': 'Andhra Pradesh (Old)', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep',
  '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

const ENTITY_TYPES: Record<string, string> = {
  P: 'Individual / Proprietorship',
  C: 'Company',
  H: 'Hindu Undivided Family (HUF)',
  F: 'Partnership Firm / LLP',
  A: 'Association of Persons (AOP)',
  T: 'Trust',
  B: 'Body of Individuals (BOI)',
  L: 'Local Authority',
  J: 'Artificial Juridical Person',
  G: 'Government',
};

export interface GstinValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
  stateCode?: string;
  stateName?: string;
  pan?: string;
  entityDescription?: string;
}

export function validateGstin(raw: string): GstinValidationResult {
  const normalized = raw.trim().toUpperCase();
  if (!GSTIN_FORMAT_RE.test(normalized)) {
    return { valid: false, normalized, error: 'GSTIN must match the 15-character statutory format.' };
  }
  const stateCodeStr = normalized.slice(0, 2);
  const stateCode = Number(stateCodeStr);
  if (!Number.isFinite(stateCode) || stateCode < 1 || stateCode > 38) {
    return { valid: false, normalized, error: 'GSTIN state code must be between 01 and 38.' };
  }
  const pan = normalized.slice(2, 12);
  const entityChar = pan[3] ?? '';
  const stateName = STATE_NAMES[stateCodeStr] ?? `State ${stateCodeStr}`;
  const entityDescription = ENTITY_TYPES[entityChar] ?? 'Registered Entity';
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
    return {
      valid: false,
      normalized,
      stateCode: stateCodeStr,
      stateName,
      pan,
      entityDescription,
      error: `Invalid GSTIN checksum (expected ${expected}).`,
    };
  }
  return { valid: true, normalized, stateCode: stateCodeStr, stateName, pan, entityDescription };
}
