import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { clampBackgroundOpacity, PUBLIC_BRAND_ASSET_URLS, resolveEffectiveBrandTitle } from '../auth/authBranding';
import { isLicenseWriteAllowed, normalizeRoleCode } from '../auth/authApi';

function readSrc(relPath: string): string {
  return readFileSync(resolve(process.cwd(), 'src', relPath), 'utf8');
}

describe('Auth / Startup / Login / Registration / SuperAdmin Desktop Parity', () => {
  it('enforces exact BrandingService fallback & opacity bounds', () => {
    expect(clampBackgroundOpacity('0.01')).toBe(0.1);
    expect(clampBackgroundOpacity('0.99')).toBe(0.65);
    expect(clampBackgroundOpacity('0.35')).toBe(0.35);
    expect(clampBackgroundOpacity(undefined)).toBe(0.25);

    expect(PUBLIC_BRAND_ASSET_URLS.banner).toBe('/api/authority/resources/BUSINESS_ASSET/application.brandImagePath');
    expect(PUBLIC_BRAND_ASSET_URLS.mark).toBe('/api/authority/resources/BUSINESS_ASSET/application.markImagePath');
    expect(PUBLIC_BRAND_ASSET_URLS.background).toBe('/api/authority/resources/BUSINESS_ASSET/application.backgroundImagePath');

    expect(
      resolveEffectiveBrandTitle({
        companyName: 'Jasvi Industries',
        applicationDisplayName: 'Local',
        tagline: '',
        startingText: '',
        description: '',
        phone: '',
        email: '',
        website: '',
        gstin: '',
        address: '',
        backgroundEnabled: true,
        backgroundScope: 'ALL_PANELS',
        backgroundOpacity: 0.25,
        version: '12.0.24',
      })
    ).toBe('Jasvi Industries');
  });

  it('normalizes role codes & license write flags accurately', () => {
    expect(normalizeRoleCode('super admin')).toBe('SUPER_ADMIN');
    expect(normalizeRoleCode(' Admin ')).toBe('ADMIN');
    expect(isLicenseWriteAllowed({ status: 'ACTIVE' })).toBe(true);
    expect(isLicenseWriteAllowed({ status: 'EXPIRED' })).toBe(false);
    expect(isLicenseWriteAllowed({ writeAllowed: false, status: 'ACTIVE' })).toBe(false);
    expect(isLicenseWriteAllowed(null)).toBe(false);
  });

  it('wires all Desktop Login, SuperAdmin Stealth Mode, MFA QR & Lockout APIs with zero dev extras', () => {
    const login = readSrc('features/auth/LoginPage.tsx');
    expect(login).toContain('Platform Owner Mode (Hidden)');
    expect(login).toContain('handleEmblemTap');
    expect(login).toContain("e.key.toUpperCase() === 'S'");
    expect(login).toContain('MfaEnrollmentModal');
    expect(login).toContain('MfaRecoveryModal');
    expect(login).toContain('ForcedPasswordChangeModal');
    expect(login).toContain('PrimaryAdminBootstrapModal');
    expect(login).toContain('LicenseActivationModal');
    expect(login).toContain('PreAuthAiHelpModal');
    expect(login).toContain('Track Pending Registration');
    expect(login).toContain('Account Unlocked by Super Admin!');
    expect(login).not.toContain('/dev/ui-kit');
    expect(login).not.toContain('VITE_API_PROXY_TARGET');
    expect(login).not.toContain('Jasvi-Admin v2');
  });

  it('wires all Desktop Registration (Company Code + Step 3 MFA + Tracker) & Forgot Password (CAPTCHA + totpRequired) flows', () => {
    const flows = readSrc('features/auth/AuthFlows.tsx');
    expect(flows).toContain('resolveRegistrationCompany');
    expect(flows).toContain('fetchRegistrationRoles');
    expect(flows).toContain('completeRegistrationMfa');
    expect(flows).toContain('fetchRegistrationStatus');
    expect(flows).toContain('totpRequired');
    expect(flows).toContain('imageBase64');
    expect(flows).toContain('QrCodePreview');
    expect(flows).not.toContain("role: 'USER'");
  });

  it('mounts StartupSplash in App.tsx and keeps auth feature files free of raw HTML controls & hex colors', () => {
    const app = readSrc('App.tsx');
    expect(app).toContain('StartupSplash');

    for (const file of [
      'features/auth/LoginPage.tsx',
      'features/auth/AuthFlows.tsx',
      'features/auth/AuthDialogs.tsx',
      'features/auth/AuthShell.tsx',
      'features/auth/StartupSplash.tsx',
      'features/auth/ReauthModal.tsx',
    ]) {
      const content = readSrc(file);
      expect(content).not.toMatch(/<[ ]?(button|input|select|textarea|table)\b/);
      expect(content).not.toMatch(/#[0-9a-fA-F]{6}\b/);
      expect(content).not.toContain('style={{');
    }
  });

  it('enforces 40/60 AuthShell split, Settings background opacity/fallbacks, Rule 13 clock & 2-col LicenseRenewalDialog', () => {
    const css = readSrc('styles/forms.css');
    expect(css).toContain('grid-template-columns: 40% 60%');
    expect(css).toContain('.auth-bg-op-25');

    const shell = readSrc('features/auth/AuthShell.tsx');
    expect(shell).toContain('bgOpacityClass');
    expect(shell).toContain('formatBusinessDateTime');
    expect(shell).toContain('backgroundFallback');
    expect(shell).not.toContain('toLocaleString');

    const dialogs = readSrc('features/auth/AuthDialogs.tsx');
    expect(dialogs).toContain('fetchLicenseCatalog');
    expect(dialogs).toContain('fetchLicenseUpiPayload');
    expect(dialogs).toContain('submitLicenseLead');
    expect(dialogs).toContain('/api/license/upi-qr-image');
    expect(dialogs).toContain('formatBusinessDate');
    expect(dialogs).toContain('size="workspace"');
  });
});
