/**
 * Integer-paise / scaled BigInt HALF_UP arithmetic matching Java BigDecimal
 * DocumentCalculationEngine.java & InvoiceTaxCalculator.java.
 *
 * Scales:
 * - Money: 100 (paise = 2 decimals)
 * - Quantity: 10_000 (4 decimals)
 * - Rate / Percent math uses BigInt rational rounding so 0.1 + 0.2 float drift is impossible.
 */

export type TaxMode = 'GST' | 'IGST';

export interface CalcLineInput {
  quantity: number | string;
  rate: number | string;
  discountPercent?: number | string;
  taxPercent?: number | string;
}

export interface CalcLineResult {
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  totalAmount: number;
}

export interface CalcChargeInput {
  amount: number | string;
  taxable?: boolean;
  taxPercent?: number | string;
}

export interface CalcChargeResult {
  amount: number;
  taxableAmount: number;
  taxAmount: number;
  totalAmount: number;
}

export interface CalcTotalsResult {
  grossItems: number;
  discountAmount: number;
  itemTaxable: number;
  chargeAmount: number;
  taxableCharges: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalTax: number;
  subtotalBeforeRound: number;
  roundOff: number;
  grandTotal: number;
  taxMode: TaxMode;
}

function parseScaled(input: number | string | undefined, decimals: number): bigint {
  if (input === undefined) return 0n;
  const raw = String(input).trim();
  if (!raw) return 0n;
  const negative = raw.startsWith('-');
  const cleaned = negative ? raw.slice(1) : raw;
  const [intPart = '0', fracPart = ''] = cleaned.split('.');
  const cleanInt = intPart.replace(/[^0-9]/g, '') || '0';
  const cleanFrac = fracPart.replace(/[^0-9]/g, '');
  const factor = BigInt(decimals);
  const padded = (cleanFrac + '0'.repeat(decimals + 1)).slice(0, decimals + 1);
  const mainFrac = padded.slice(0, Number(factor));
  const roundDigit = Number(padded[Number(factor)] ?? '0');
  let value = BigInt(cleanInt) * 10n ** factor + BigInt(mainFrac || '0');
  if (roundDigit >= 5) value += 1n;
  return negative ? -value : value;
}

function divHalfUp(numerator: bigint, denominator: bigint): bigint {
  const negative = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const q = absNum / absDen;
  const r = absNum % absDen;
  const rounded = r * 2n >= absDen ? q + 1n : q;
  return negative ? -rounded : rounded;
}

function paiseToNumber(paise: bigint): number {
  return Number(paise) / 100;
}

function clampNonNegative(v: bigint): bigint {
  return v < 0n ? 0n : v;
}

export function normalizeTaxMode(val?: string | null): TaxMode {
  const norm = (val ?? '').trim().toUpperCase();
  return norm === 'IGST' || norm === 'INTERSTATE' || norm === 'INTER STATE' || norm === 'INTER_STATE'
    ? 'IGST'
    : 'GST';
}

export function roundMoney(val: number | string): number {
  return paiseToNumber(parseScaled(val, 2));
}

function calcLinePaise(input: CalcLineInput) {
  const qtyScaled = clampNonNegative(parseScaled(input.quantity, 4)); // 10^4
  const ratePaise = clampNonNegative(parseScaled(input.rate, 2)); // 10^2
  const rawDisc = clampNonNegative(parseScaled(input.discountPercent, 4)); // % * 10^4
  const discClamped = rawDisc > 1_000_000n ? 1_000_000n : rawDisc; // max 100%
  const taxScaled = clampNonNegative(parseScaled(input.taxPercent, 4)); // % * 10^4

  const grossPaise = divHalfUp(qtyScaled * ratePaise, 10_000n);
  const discountPaise = divHalfUp(grossPaise * discClamped, 1_000_000n);
  const taxablePaise = clampNonNegative(grossPaise - discountPaise);
  const taxPaise = divHalfUp(taxablePaise * taxScaled, 1_000_000n);
  const totalPaise = taxablePaise + taxPaise;

  return { grossPaise, discountPaise, taxablePaise, taxPaise, totalPaise };
}

export function calculateLine(input: CalcLineInput): CalcLineResult {
  const p = calcLinePaise(input);
  return {
    grossAmount: paiseToNumber(p.grossPaise),
    discountAmount: paiseToNumber(p.discountPaise),
    taxableAmount: paiseToNumber(p.taxablePaise),
    taxAmount: paiseToNumber(p.taxPaise),
    totalAmount: paiseToNumber(p.totalPaise),
  };
}

function calcChargePaise(input: CalcChargeInput) {
  const amtPaise = clampNonNegative(parseScaled(input.amount, 2));
  const taxable = Boolean(input.taxable);
  const taxScaled = taxable ? clampNonNegative(parseScaled(input.taxPercent, 4)) : 0n;
  const taxablePaise = taxable ? amtPaise : 0n;
  const taxPaise = taxable ? divHalfUp(amtPaise * taxScaled, 1_000_000n) : 0n;
  return { amtPaise, taxablePaise, taxPaise, totalPaise: amtPaise + taxPaise };
}

export function calculateCharge(input: CalcChargeInput): CalcChargeResult {
  const p = calcChargePaise(input);
  return {
    amount: paiseToNumber(p.amtPaise),
    taxableAmount: paiseToNumber(p.taxablePaise),
    taxAmount: paiseToNumber(p.taxPaise),
    totalAmount: paiseToNumber(p.totalPaise),
  };
}

export function calculateDocumentTotals(
  lines: readonly CalcLineInput[],
  charges: readonly CalcChargeInput[] = [],
  taxMode: string = 'GST',
  roundToRupee: boolean = true
): CalcTotalsResult {
  let grossItems = 0n;
  let discountAmount = 0n;
  let itemTaxable = 0n;
  let lineTax = 0n;

  for (const line of lines) {
    const r = calcLinePaise(line);
    grossItems += r.grossPaise;
    discountAmount += r.discountPaise;
    itemTaxable += r.taxablePaise;
    lineTax += r.taxPaise;
  }

  let chargeAmount = 0n;
  let taxableCharges = 0n;
  let chargeTax = 0n;

  for (const ch of charges) {
    const r = calcChargePaise(ch);
    chargeAmount += r.amtPaise;
    taxableCharges += r.taxablePaise;
    chargeTax += r.taxPaise;
  }

  const taxableAmount = itemTaxable + taxableCharges;
  const totalTax = lineTax + chargeTax;
  const mode = normalizeTaxMode(taxMode);

  let cgstPaise = 0n;
  let sgstPaise = 0n;
  let igstPaise = 0n;

  if (mode === 'IGST') {
    igstPaise = totalTax;
  } else {
    // Exact desktop parity: CGST rounded HALF_UP, SGST is exact remainder
    cgstPaise = divHalfUp(totalTax, 2n);
    sgstPaise = totalTax - cgstPaise;
  }

  const subtotalBeforeRound = taxableAmount + (chargeAmount - taxableCharges) + totalTax;
  const grandTotal = roundToRupee ? divHalfUp(subtotalBeforeRound, 100n) * 100n : subtotalBeforeRound;
  const roundOff = grandTotal - subtotalBeforeRound;

  return {
    grossItems: paiseToNumber(grossItems),
    discountAmount: paiseToNumber(discountAmount),
    itemTaxable: paiseToNumber(itemTaxable),
    chargeAmount: paiseToNumber(chargeAmount),
    taxableCharges: paiseToNumber(taxableCharges),
    taxableAmount: paiseToNumber(taxableAmount),
    cgstAmount: paiseToNumber(cgstPaise),
    sgstAmount: paiseToNumber(sgstPaise),
    igstAmount: paiseToNumber(igstPaise),
    totalTax: paiseToNumber(totalTax),
    subtotalBeforeRound: paiseToNumber(subtotalBeforeRound),
    roundOff: paiseToNumber(roundOff),
    grandTotal: paiseToNumber(grandTotal),
    taxMode: mode,
  };
}
