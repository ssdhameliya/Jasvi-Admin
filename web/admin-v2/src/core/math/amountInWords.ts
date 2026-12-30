/**
 * Canonical Indian Rupees Amount-in-Words converter matching legacy
 * AmountInWordsConverter.js and desktop AmountInWordsConverter.java.
 */

const ONES = [
  '',
  'ONE',
  'TWO',
  'THREE',
  'FOUR',
  'FIVE',
  'SIX',
  'SEVEN',
  'EIGHT',
  'NINE',
  'TEN',
  'ELEVEN',
  'TWELVE',
  'THIRTEEN',
  'FOURTEEN',
  'FIFTEEN',
  'SIXTEEN',
  'SEVENTEEN',
  'EIGHTEEN',
  'NINETEEN',
] as const;

const TENS = [
  '',
  '',
  'TWENTY',
  'THIRTY',
  'FORTY',
  'FIFTY',
  'SIXTY',
  'SEVENTY',
  'EIGHTY',
  'NINETY',
] as const;

function twoDigits(value: number): string {
  if (value < 20) return ONES[value] ?? '';
  const tens = TENS[Math.floor(value / 10)] ?? '';
  const ones = ONES[value % 10] ?? '';
  return ones ? `${tens} ${ones}` : tens;
}

function convertInteger(raw: number): string {
  let n = raw;
  const parts: string[] = [];
  const pushGroup = (val: number, label: string) => {
    if (val > 0) parts.push(`${twoDigits(val)} ${label}`);
  };
  const crore = Math.floor(n / 10_000_000);
  n %= 10_000_000;
  const lakh = Math.floor(n / 100_000);
  n %= 100_000;
  const thousand = Math.floor(n / 1_000);
  n %= 1_000;
  const hundred = Math.floor(n / 100);
  n %= 100;

  pushGroup(crore, 'CRORE');
  pushGroup(lakh, 'LAKH');
  pushGroup(thousand, 'THOUSAND');
  if (hundred > 0) parts.push(`${ONES[hundred] ?? ''} HUNDRED`);
  if (n > 0) parts.push(twoDigits(n));
  return parts.join(' ').trim().replace(/\s+/g, ' ');
}

export function indianRupeesInWords(value: number | string): string {
  const num = Number(value) || 0;
  if (Math.abs(num) < 0.005) return 'ZERO RUPEES ONLY';
  if (num < 0) return `MINUS ${indianRupeesInWords(Math.abs(num))}`;

  const [rupeeStr = '0', paiseStr = '00'] = Math.abs(num).toFixed(2).split('.');
  const rupees = Number.parseInt(rupeeStr, 10);
  const paise = Number.parseInt(paiseStr, 10);

  const out: string[] = [];
  if (rupees > 0) {
    out.push(`${convertInteger(rupees)} RUPEES`);
  }
  if (paise > 0) {
    if (out.length > 0) out.push('AND');
    out.push(`${twoDigits(paise)} PAISE`);
  }
  out.push('ONLY');
  return out.join(' ').trim().replace(/\s+/g, ' ');
}
