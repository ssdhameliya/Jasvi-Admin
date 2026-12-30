export interface SettingsPanelProps {
  values: Record<string, string>;
  draft: Record<string, string>;
  setField: (key: string, value: string) => void;
  saveImmediate: (key: string, value: string) => void;
  saveBatch: (batch: Record<string, string>) => void;
  saving?: boolean;
}

export function getVal(
  values: Record<string, string>,
  draft: Record<string, string>,
  key: string,
  fallback = ''
): string {
  if (key in draft) return draft[key] ?? fallback;
  return values[key] ?? fallback;
}

export function isBool(raw: string | undefined, defaultValue = false): boolean {
  if (raw === undefined || raw.trim() === '') return defaultValue;
  const n = raw.trim().toLowerCase();
  return n === 'true' || n === '1' || n === 'yes' || n === 'on';
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
