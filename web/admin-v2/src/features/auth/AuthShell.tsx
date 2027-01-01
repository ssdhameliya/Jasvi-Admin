import { useEffect, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { ErpIcon } from '../../components/erp/ErpControls';
import {
  PUBLIC_BRAND_ASSET_URLS,
  bgOpacityClass,
  loadCachedBrandSnapshot,
  resolveEffectiveBrandTitle,
  saveCachedBrandSnapshotFromSettings,
  type BrandSettingsSnapshot,
} from '../../core/auth/authBranding';
import { fetchPublicBranding } from '../../core/auth/authApi';
import { formatBusinessDateTime } from '../../core/clock/businessClock';

export function QrCodePreview({ value, size = 210 }: { value: string; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let active = true;
    setErr(false);
    setDataUrl(null);
    if (!value) return;
    void QRCode.toDataURL(value, { width: size, margin: 1 })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setErr(true);
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (err || !value) {
    return (
      <div className="auth-qr-fallback text-xs erp-fg-neutral">
        QR rendering unavailable — use the manual setup key below.
      </div>
    );
  }
  if (!dataUrl) {
    return <div className="auth-qr-fallback text-xs erp-fg-neutral">Generating QR code…</div>;
  }
  return <img src={dataUrl} alt="Authenticator QR code" width={size} height={size} className="auth-qr-image" />;
}

export function AuthBrandPanel({
  brand,
  onLogoTap,
}: {
  brand: BrandSettingsSnapshot;
  onLogoTap?: () => void;
}) {
  const [bannerSrc, setBannerSrc] = useState<string>(PUBLIC_BRAND_ASSET_URLS.banner);
  const [bannerOk, setBannerOk] = useState(true);
  const [markSrc, setMarkSrc] = useState<string>(PUBLIC_BRAND_ASSET_URLS.mark);
  const [markOk, setMarkOk] = useState(true);
  const appTitle = resolveEffectiveBrandTitle(brand);

  return (
    <aside className="auth-brand-panel" aria-label="Application Branding">
      <div className="auth-brand-spacer" />
      {bannerOk ? (
        <div className="auth-brand-banner-box" onClick={onLogoTap}>
          <img
            src={bannerSrc}
            alt={appTitle}
            className="auth-brand-banner-img"
            onError={() => {
              if (bannerSrc === PUBLIC_BRAND_ASSET_URLS.banner) {
                setBannerSrc(PUBLIC_BRAND_ASSET_URLS.bannerFallback);
              } else {
                setBannerOk(false);
              }
            }}
          />
        </div>
      ) : markOk ? (
        <div className="auth-brand-mark-box" onClick={onLogoTap}>
          <img
            src={markSrc}
            alt={`${appTitle} mark`}
            className="auth-brand-mark-img"
            onError={() => {
              if (markSrc === PUBLIC_BRAND_ASSET_URLS.mark) {
                setMarkSrc(PUBLIC_BRAND_ASSET_URLS.markFallback);
              } else if (markSrc === PUBLIC_BRAND_ASSET_URLS.markFallback) {
                setMarkSrc(PUBLIC_BRAND_ASSET_URLS.companyLogoFallback);
              } else {
                setMarkOk(false);
              }
            }}
          />
        </div>
      ) : (
        <div className="auth-brand-mark-box" onClick={onLogoTap}>
          <ErpIcon name="security" size={32} tone="primary" />
        </div>
      )}
      <h1 className="auth-brand-title">{appTitle}</h1>
      <div className="auth-brand-line" />
      <p className="auth-brand-subtitle">{brand.tagline}</p>
      <p className="auth-brand-quote">{brand.description}</p>
      <span className="auth-version-pill">Version {brand.version}</span>
      <div className="auth-brand-spacer" />
    </aside>
  );
}

export function SharedAuthFooter({ brand }: { brand: BrandSettingsSnapshot }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const appTitle = resolveEffectiveBrandTitle(brand);
  return (
    <footer className="auth-footer">
      <span className="auth-footer-item erp-fg-success">
        <ErpIcon name="security" size={13} tone="success" />
        <span>Secure • Cloud • Reliable</span>
      </span>
      <span className="auth-footer-item erp-fg-primary">
        <ErpIcon name="company" size={13} tone="primary" />
        <span>{appTitle}</span>
      </span>
      {brand.phone ? (
        <span className="auth-footer-item erp-fg-info">
          <ErpIcon name="phone" size={13} tone="info" />
          <span>{brand.phone}</span>
        </span>
      ) : null}
      {brand.email ? (
        <span className="auth-footer-item erp-fg-purple">
          <ErpIcon name="email" size={13} tone="purple" />
          <span>{brand.email}</span>
        </span>
      ) : null}
      {brand.website ? (
        <span className="auth-footer-item erp-fg-teal">
          <ErpIcon name="link" size={13} tone="teal" />
          <span>{brand.website}</span>
        </span>
      ) : null}
      <span className="auth-footer-item erp-mono erp-fg-neutral">
        <ErpIcon name="calendar" size={13} tone="neutral" />
        <span>{formatBusinessDateTime(now)}</span>
      </span>
    </footer>
  );
}

export function AuthShellLayout({
  children,
  brandOverride,
  companyNameFallback,
  onLogoTap,
}: {
  children: ReactNode;
  brandOverride?: BrandSettingsSnapshot;
  companyNameFallback?: string;
  onLogoTap?: () => void;
}) {
  const [liveBrand, setLiveBrand] = useState<BrandSettingsSnapshot | null>(null);
  useEffect(() => {
    if (brandOverride) return;
    let active = true;
    void fetchPublicBranding()
      .then((values) => {
        if (!active || Object.keys(values).length === 0) return;
        saveCachedBrandSnapshotFromSettings(values);
        setLiveBrand(loadCachedBrandSnapshot());
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [brandOverride]);

  const cached = brandOverride ?? liveBrand ?? loadCachedBrandSnapshot();
  const brand: BrandSettingsSnapshot =
    !cached.companyName && companyNameFallback
      ? { ...cached, companyName: companyNameFallback }
      : cached;
  const [bgSrc, setBgSrc] = useState<string>(PUBLIC_BRAND_ASSET_URLS.background);
  const [bgOk, setBgOk] = useState(brand.backgroundEnabled);

  return (
    <div className="auth-shell-root">
      <div className="auth-shell-main">
        <AuthBrandPanel brand={brand} onLogoTap={onLogoTap} />
        <main className="auth-center-panel">
          {brand.backgroundEnabled && bgOk ? (
            <img
              src={bgSrc}
              alt=""
              aria-hidden="true"
              className={`auth-center-bg-img ${bgOpacityClass(brand.backgroundOpacity)}`}
              onError={() => {
                if (bgSrc === PUBLIC_BRAND_ASSET_URLS.background) {
                  setBgSrc(PUBLIC_BRAND_ASSET_URLS.backgroundFallback);
                } else {
                  setBgOk(false);
                }
              }}
            />
          ) : null}
          <div className="auth-center-scroll">{children}</div>
        </main>
      </div>
      <SharedAuthFooter brand={brand} />
    </div>
  );
}
