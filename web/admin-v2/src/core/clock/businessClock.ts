/**
 * Rule 13 (Settings-Driven Dates & Business Clock):
 * All date/time formatting and presets across Jasvi-Admin v2 route through this module.
 */

export interface ClockConfig {
  timezone: string;
  datePattern: 'DD-MM-YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'MM/DD/YYYY';
  time24h: boolean;
}

const DEFAULT_CONFIG: ClockConfig = {
  timezone: 'Asia/Kolkata',
  datePattern: 'DD-MM-YYYY',
  time24h: false,
};

let currentConfig: ClockConfig = DEFAULT_CONFIG;

export function configureBusinessClock(partial: Partial<ClockConfig>): void {
  currentConfig = { ...currentConfig, ...partial };
}

export function getBusinessClockConfig(): ClockConfig {
  return currentConfig;
}

export function todayBusinessIso(offsetDays = 0, now = new Date()): string {
  const target = new Date(now.getTime() + offsetDays * 86_400_000);
  const p = dateParts(target, currentConfig.timezone);
  return `${p.yyyy}-${p.mm}-${p.dd}`;
}

export function addDaysToIso(isoDate: string, days: number): string {
  if (!isoDate) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

function dateParts(date: Date, timezone = currentConfig.timezone) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) {
    map[part.type] = part.value;
  }
  return {
    yyyy: map.year ?? '1970',
    mm: map.month ?? '01',
    dd: map.day ?? '01',
    hh: map.hour ?? '00',
    mi: map.minute ?? '00',
    ss: map.second ?? '00',
  };
}

export function formatBusinessDate(input: Date | string | null | undefined, cfg: ClockConfig = currentConfig): string {
  if (!input) return '—';
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '—';
  const { dd, mm, yyyy } = dateParts(d, cfg.timezone);
  switch (cfg.datePattern) {
    case 'DD/MM/YYYY':
      return `${dd}/${mm}/${yyyy}`;
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    case 'MM/DD/YYYY':
      return `${mm}/${dd}/${yyyy}`;
    default:
      return `${dd}-${mm}-${yyyy}`;
  }
}

export function formatBusinessDateTime(input: Date | string | null | undefined, cfg: ClockConfig = currentConfig): string {
  if (!input) return '—';
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '—';
  const { hh, mi, ss } = dateParts(d, cfg.timezone);
  const datePart = formatBusinessDate(d, cfg);
  if (cfg.time24h) return `${datePart} ${hh}:${mi}:${ss}`;
  const hNum = Number.parseInt(hh, 10);
  const ampm = hNum >= 12 ? 'PM' : 'AM';
  const h12 = String(hNum % 12 || 12).padStart(2, '0');
  return `${datePart} ${h12}:${mi}:${ss} ${ampm}`;
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatInr(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return inrFormatter.format(num);
}

export type QuickDatePreset = 'ALL' | 'TODAY' | 'YESTERDAY' | '7D' | '30D' | 'THIS_FY' | 'THIS_QUARTER';

export const QUICK_DATE_PRESETS: readonly { key: QuickDatePreset; label: string }[] = [
  { key: 'ALL', label: 'All' },
  { key: 'TODAY', label: 'Today' },
  { key: 'YESTERDAY', label: 'Yesterday' },
  { key: '7D', label: '7D' },
  { key: '30D', label: '30D' },
  { key: 'THIS_FY', label: 'This FY' },
  { key: 'THIS_QUARTER', label: 'This Quarter' },
];

export function resolveDatePreset(preset: QuickDatePreset, now = new Date()): { from: string | null; to: string | null } {
  const toIso = (d: Date) => {
    const p = dateParts(d);
    return `${p.yyyy}-${p.mm}-${p.dd}`;
  };
  if (preset === 'ALL') return { from: null, to: null };
  const today = new Date(now);
  if (preset === 'TODAY') return { from: toIso(today), to: toIso(today) };
  if (preset === 'YESTERDAY') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { from: toIso(y), to: toIso(y) };
  }
  if (preset === '7D') {
    const f = new Date(now);
    f.setDate(f.getDate() - 6);
    return { from: toIso(f), to: toIso(today) };
  }
  if (preset === '30D') {
    const f = new Date(now);
    f.setDate(f.getDate() - 29);
    return { from: toIso(f), to: toIso(today) };
  }
  const month = now.getMonth(); // 0-indexed
  const year = now.getFullYear();
  if (preset === 'THIS_FY') {
    const fyStartYear = month >= 3 ? year : year - 1;
    return { from: `${fyStartYear}-04-01`, to: `${fyStartYear + 1}-03-31` };
  }
  const qStartMonth = Math.floor(month / 3) * 3;
  const qStart = new Date(year, qStartMonth, 1);
  const qEnd = new Date(year, qStartMonth + 3, 0);
  return { from: toIso(qStart), to: toIso(qEnd) };
}
