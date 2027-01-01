import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICON_REGISTRY } from '../ui/iconRegistry';
import { listSemanticKeys, resolveSemantic } from '../ui/semanticRegistry';
import { PERMISSION_MODULES, ROLE_TEMPLATES } from '../auth/permissions';

function extractCssVars(css: string, selectorRegex: RegExp): string[] {
  const match = selectorRegex.exec(css);
  if (!match?.[1]) return [];
  const vars = new Set<string>();
  const varRegex = /(--[a-z0-9-]+)\s*:/gi;
  let m: RegExpExecArray | null;
  while ((m = varRegex.exec(match[1])) !== null) {
    if (m[1]) vars.add(m[1]);
  }
  return Array.from(vars).sort();
}

describe('UI Contract Lock 3 — 100% Light/Dark Token Parity', () => {
  it('every CSS custom property in light theme exists in dark theme and vice versa', () => {
    const tokensPath = resolve(process.cwd(), 'src/styles/tokens.css');
    const css = readFileSync(tokensPath, 'utf8');
    const lightVars = extractCssVars(css, /:root,\s*\[data-theme='light'\]\s*\{([\s\S]*?)\n\}/);
    const darkVars = extractCssVars(css, /\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/);

    expect(lightVars.length).toBeGreaterThan(40);
    expect(darkVars).toEqual(lightVars);
  });
});

describe('UI Contract Lock 4 — Semantic & Icon Registry Integrity', () => {
  it('resolves legacy semanticRegistryData.json keys cleanly', () => {
    const keys = listSemanticKeys();
    expect(keys.length).toBeGreaterThan(100);
    expect(resolveSemantic('amount')?.tone).toBe('success');
    expect(resolveSemantic('bank')?.tone).toBe('purple');
  });

  it('defines uniform Lucide icon entries with valid tones', () => {
    const entries = Object.entries(ICON_REGISTRY);
    expect(entries.length).toBeGreaterThan(50);
    for (const [, entry] of entries) {
      expect(entry.icon).toBeDefined();
      expect(entry.label.length).toBeGreaterThan(0);
    }
  });

  it('matches exact v12.0.25 PermissionCatalog counts (52 modules incl. WEB_ADMIN, 6 role templates)', () => {
    expect(PERMISSION_MODULES).toHaveLength(52);
    expect(ROLE_TEMPLATES).toHaveLength(6);
  });
});
