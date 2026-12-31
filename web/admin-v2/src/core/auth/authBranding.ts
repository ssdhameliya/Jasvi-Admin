export interface BrandSettingsSnapshot {
  companyName: string;
  applicationDisplayName: string;
  tagline: string;
  startingText: string;
  description: string;
  phone: string;
  email: string;
  website: string;
  gstin: string;
  address: string;
  backgroundEnabled: boolean;
  backgroundScope: 'ALL_PANELS' | 'AUTH_ONLY';
  backgroundOpacity: number;
  version: string;
}

const BRAND_CACHE_KEY = 'jasvi.admin.v2.brandSnapshot';

export const PUBLIC_BRAND_ASSET_URLS = {
  banner: '/api/authority/resources/BUSINESS_ASSET/application.brandImagePath',
  bannerFallback: '/api/authority/resources/BUSINESS_ASSET/application.banner',
  mark: '/api/authority/resources/BUSINESS_ASSET/application.markImagePath',
  markFallback: '/api/authority/resources/BUSINESS_ASSET/application.mark',
  companyLogoFallback: '/api/authority/resources/BUSINESS_ASSET/company.logoPath',
  background: '/api/authority/resources/BUSINESS_ASSET/application.backgroundImagePath',
  backgroundFallback: '/api/authority/resources/BUSINESS_ASSET/application.background',
} as const;

export function bgOpacityClass(raw: number): string {
  const clamped = clampBackgroundOpacity(raw);
  const step = Math.round((clamped * 100) / 5) * 5;
  return `auth-bg-op-${Math.max(10, Math.min(65, step))}`;
}

const DEFAULT_BRAND: BrandSettingsSnapshot = {
  companyName: '',
  applicationDisplayName: '',
  tagline: 'Business Management Suite',
  startingText: 'Preparing your business workspace…',
  description: 'Precision in Engineering Excellence in Business.',
  phone: '',
  email: '',
  website: '',
  gstin: '',
  address: '',
  backgroundEnabled: true,
  backgroundScope: 'ALL_PANELS',
  backgroundOpacity: 0.25,
  version: '12.0.24',
};

export function clampBackgroundOpacity(raw: string | number | undefined): number {
  const num = typeof raw === 'number' ? raw : Number(raw ?? '0.25');
  if (!Number.isFinite(num)) return 0.25;
  return Math.max(0.1, Math.min(0.65, num));
}

export function loadCachedBrandSnapshot(): BrandSettingsSnapshot {
  if (typeof window === 'undefined') return DEFAULT_BRAND;
  try {
    const raw = window.localStorage.getItem(BRAND_CACHE_KEY);
    if (!raw) return DEFAULT_BRAND;
    const parsed = JSON.parse(raw) as Partial<BrandSettingsSnapshot>;
    return {
      companyName: typeof parsed.companyName === 'string' ? parsed.companyName : '',
      applicationDisplayName: typeof parsed.applicationDisplayName === 'string' ? parsed.applicationDisplayName : '',
      tagline: typeof parsed.tagline === 'string' && parsed.tagline.trim() ? parsed.tagline : DEFAULT_BRAND.tagline,
      startingText:
        typeof parsed.startingText === 'string' && parsed.startingText.trim()
          ? parsed.startingText
          : DEFAULT_BRAND.startingText,
      description:
        typeof parsed.description === 'string' && parsed.description.trim()
          ? parsed.description
          : DEFAULT_BRAND.description,
      phone: typeof parsed.phone === 'string' ? parsed.phone : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      website: typeof parsed.website === 'string' ? parsed.website : '',
      gstin: typeof parsed.gstin === 'string' ? parsed.gstin : '',
      address: typeof parsed.address === 'string' ? parsed.address : '',
      backgroundEnabled: parsed.backgroundEnabled !== false,
      backgroundScope: parsed.backgroundScope === 'AUTH_ONLY' ? 'AUTH_ONLY' : 'ALL_PANELS',
      backgroundOpacity: clampBackgroundOpacity(parsed.backgroundOpacity),
      version: typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version : DEFAULT_BRAND.version,
    };
  } catch {
    return DEFAULT_BRAND;
  }
}

export function saveCachedBrandSnapshotFromSettings(values: Record<string, string>, version?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const prev = loadCachedBrandSnapshot();
    const bgEnabledRaw = (values['application.backgroundEnabled'] ?? '').trim().toLowerCase();
    const bgEnabled = bgEnabledRaw ? bgEnabledRaw !== 'false' && bgEnabledRaw !== 'no' : prev.backgroundEnabled;
    const scopeRaw = (values['application.backgroundScope'] ?? '').trim().toUpperCase();
    const bgScope: 'ALL_PANELS' | 'AUTH_ONLY' =
      scopeRaw === 'AUTH_ONLY' ? 'AUTH_ONLY' : scopeRaw === 'ALL_PANELS' ? 'ALL_PANELS' : prev.backgroundScope;
    const startRaw = (values['application.startingText'] ?? '').trim();
    const cleanStarting =
      !startRaw || ['welcome', 'starting...', 'starting'].includes(startRaw.toLowerCase())
        ? prev.startingText
        : startRaw;

    const next: BrandSettingsSnapshot = {
      companyName: (values['company.name'] ?? '').trim() || prev.companyName,
      applicationDisplayName: (values['application.displayName'] ?? '').trim() || prev.applicationDisplayName,
      tagline:
        (values['application.tagline'] ?? '').trim() ||
        (values['company.tagline'] ?? '').trim() ||
        prev.tagline,
      startingText: cleanStarting,
      description:
        (values['application.loginDescription'] ?? '').trim() ||
        (values['application.description'] ?? '').trim() ||
        prev.description,
      phone: (values['company.phone'] ?? '').trim() || prev.phone,
      email: (values['company.email'] ?? '').trim() || prev.email,
      website: (values['company.website'] ?? '').trim() || prev.website,
      gstin: (values['company.gstin'] ?? '').trim() || prev.gstin,
      address: (values['company.address'] ?? '').trim() || prev.address,
      backgroundEnabled: bgEnabled,
      backgroundScope: bgScope,
      backgroundOpacity: values['application.backgroundOpacity']
        ? clampBackgroundOpacity(values['application.backgroundOpacity'])
        : prev.backgroundOpacity,
      version: version?.trim() || prev.version,
    };
    window.localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal if storage unavailable
  }
}

export function resolveEffectiveBrandTitle(snapshot: BrandSettingsSnapshot): string {
  return snapshot.companyName || snapshot.applicationDisplayName || 'DSE ERP';
}
