/**
 * Rule 13 (Settings-Driven Dates & Business Clock):
 * All date/time formatting and presets across Jasvi-Admin v2 route through this module.
 */

export interface ClockConfig {
  timezone: string;
  datePattern: 'DD-MM-YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD' | 'MM/DD/YYYY' | 'DD MMM YYYY';
  time24h: boolean;
}

const DEFAULT_CONFIG: ClockConfig = {
  timezone: 'Asia/Kolkata',
  datePattern: 'DD/MM/YYYY',
  time24h: false,
};

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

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

export function monthsAgoBusinessIso(months: number, now = new Date()): string {
  const today = todayBusinessIso(0, now);
  const [yStr = '2026', mStr = '01', dStr = '01'] = today.split('-');
  const d = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 - months, Number(dStr)));
  return d.toISOString().slice(0, 10);
}

export function addDaysToIso(isoDate: string, days: number): string {
  if (!isoDate) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!m) return isoDate;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

function parseCalendarParts(input: string): { dd: string; mm: string; yyyy: string } | null {
  const s = input.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return { yyyy: m[1] ?? '1970', mm: m[2] ?? '01', dd: m[3] ?? '01' };
  m = /^(\d{2})[-/](\d{2})[-/](\d{4})$/.exec(s);
  if (m) return { dd: m[1] ?? '01', mm: m[2] ?? '01', yyyy: m[3] ?? '1970' };
  return null;
}

function formatParts(dd: string, mm: string, yyyy: string, pattern: ClockConfig['datePattern']): string {
  switch (pattern) {
    case 'DD/MM/YYYY':
      return `${dd}/${mm}/${yyyy}`;
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    case 'MM/DD/YYYY':
      return `${mm}/${dd}/${yyyy}`;
    case 'DD MMM YYYY': {
      const idx = Math.max(0, Math.min(11, Number.parseInt(mm, 10) - 1));
      return `${dd} ${MONTHS_SHORT[idx] ?? mm} ${yyyy}`;
    }
    default:
      return `${dd}-${mm}-${yyyy}`;
  }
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
  if (typeof input === 'string') {
    const cal = parseCalendarParts(input);
    if (cal) return formatParts(cal.dd, cal.mm, cal.yyyy, cfg.datePattern);
  }
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return '—';
  const { dd, mm, yyyy } = dateParts(d, cfg.timezone);
  return formatParts(dd, mm, yyyy, cfg.datePattern);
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
  if (preset === 'ALL') return { from: null, to: null };
  const todayIso = todayBusinessIso(0, now);
  if (preset === 'TODAY') return { from: todayIso, to: todayIso };
  if (preset === 'YESTERDAY') {
    const y = todayBusinessIso(-1, now);
    return { from: y, to: y };
  }
  if (preset === '7D') return { from: todayBusinessIso(-6, now), to: todayIso };
  if (preset === '30D') return { from: todayBusinessIso(-29, now), to: todayIso };
  const [yStr = '2026', mStr = '01'] = todayIso.split('-');
  const year = Number(yStr);
  const month = Number(mStr) - 1; // 0-indexed
  if (preset === 'THIS_FY') {
    const fyStartYear = month >= 3 ? year : year - 1;
    return { from: `${fyStartYear}-04-01`, to: `${fyStartYear + 1}-03-31` };
  }
  const qStartMonth = Math.floor(month / 3) * 3;
  const qStart = new Date(Date.UTC(year, qStartMonth, 1));
  const qEnd = new Date(Date.UTC(year, qStartMonth + 3, 0));
  return { from: qStart.toISOString().slice(0, 10), to: qEnd.toISOString().slice(0, 10) };
}
