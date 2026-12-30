export interface DiagnosticEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  source: string;
  message: string;
}

const MAX_ENTRIES = 100;
const buffer: DiagnosticEntry[] = [];

export function recordDiagnostic(level: DiagnosticEntry['level'], source: string, message: string): void {
  buffer.unshift({ timestamp: new Date().toISOString(), level, source, message });
  if (buffer.length > MAX_ENTRIES) buffer.length = MAX_ENTRIES;
}

export function getDiagnostics(): readonly DiagnosticEntry[] {
  return [...buffer];
}

export function clearDiagnostics(): void {
  buffer.length = 0;
}
