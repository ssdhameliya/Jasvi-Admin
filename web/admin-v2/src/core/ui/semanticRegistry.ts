import rawRegistry from './semanticRegistryData.json';
import type { SemanticTone } from './iconRegistry';

interface LegacySemanticEntry {
  icon?: string;
  fa?: string;
  colour?: string;
}

interface LegacyRegistryFile {
  semantics: Record<string, LegacySemanticEntry>;
}

const COLOUR_TO_TONE: Record<string, SemanticTone> = {
  blue: 'info',
  cyan: 'primary',
  green: 'success',
  emerald: 'success',
  red: 'danger',
  rose: 'danger',
  amber: 'warning',
  yellow: 'warning',
  orange: 'orange',
  purple: 'purple',
  violet: 'purple',
  indigo: 'indigo',
  teal: 'teal',
  pink: 'pink',
  grey: 'neutral',
  gray: 'neutral',
  slate: 'neutral',
};

const typedRaw = rawRegistry as LegacyRegistryFile;

export interface ResolvedSemantic {
  key: string;
  tone: SemanticTone;
  legacyIcon: string;
}

export function resolveSemantic(key: string): ResolvedSemantic | undefined {
  const normalized = key.trim().toLowerCase().replace(/[\s_]+/g, '-');
  const entry = typedRaw.semantics[normalized];
  if (!entry) return undefined;
  const colour = (entry.colour ?? '').toLowerCase();
  return {
    key: normalized,
    tone: COLOUR_TO_TONE[colour] ?? 'neutral',
    legacyIcon: entry.icon ?? '',
  };
}

export function listSemanticKeys(): string[] {
  return Object.keys(typedRaw.semantics).sort();
}

export const SEMANTIC_FALLBACK_TONES: Record<string, SemanticTone> = {
  PAID: 'success',
  APPROVED: 'success',
  ACTIVE: 'success',
  COMPLETED: 'success',
  POSTED: 'success',
  PENDING: 'warning',
  PENDING_APPROVAL: 'warning',
  PARTIAL: 'warning',
  DRAFT: 'neutral',
  REJECTED: 'danger',
  CANCELLED: 'danger',
  OVERDUE: 'danger',
  FAILED: 'danger',
  OPEN: 'info',
  DISPATCHED: 'teal',
  UAT: 'warning',
  PROD: 'success',
};

export function statusTone(status: string): SemanticTone {
  const norm = status.trim().toUpperCase().replace(/[\s-]+/g, '_');
  return SEMANTIC_FALLBACK_TONES[norm] ?? 'neutral';
}
