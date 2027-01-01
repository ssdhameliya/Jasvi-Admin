/**
 * Shared register Export All helpers (Rule 20 — single source of truth).
 * - configurePdfBranding: hydrated automatically by SettingsProvider on login/save.
 * - fetchAllFilteredPages: iterates server pagination (size=200) across all matching rows.
 * - buildBrandedRegisterPdfHtml / openPrintableRegisterPdf: 1:1 Web parity with
 *   Jasvi-Desktop EnterpriseBrandedPdfService.java (banner, logo, tagline, address,
 *   contacts, GSTIN/PAN, KPI strip, navy table, zebra rows, signatory, running footer).
 * - recordDownloadTransfer: non-blocking audit log POST to /api/downloads.
 */
import { apiRequest } from '../api/httpClient';
import { PUBLIC_BRAND_ASSET_URLS, loadCachedBrandSnapshot } from '../auth/authBranding';
import { formatBusinessDate, formatBusinessDateTime } from '../clock/businessClock';

export interface PdfKpiMetric {
  label: string;
  value: string;
}

export interface PdfBrandingConfig {
  companyName: string;
  tagline: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  gstin: string;
  pan: string;
  logoUrl?: string;
  signatureUrl?: string;
}

let cachedPdfBranding: PdfBrandingConfig | null = null;

export function configurePdfBranding(values: Record<string, string>): void {
  const clean = (k: string) => (values[k] ?? '').trim();
  const hasSig = Boolean(clean('company.signaturePath'));
  cachedPdfBranding = {
    companyName: clean('company.name') || clean('application.displayName'),
    tagline: clean('company.tagline') || clean('application.tagline'),
    address: clean('company.address'),
    phone: clean('company.phone'),
    email: clean('company.email'),
    website: clean('company.website'),
    gstin: clean('company.gstin'),
    pan: clean('company.pan'),
    logoUrl: PUBLIC_BRAND_ASSET_URLS.companyLogoFallback,
    signatureUrl: hasSig ? '/api/authority/resources/BUSINESS_ASSET/company.signaturePath' : undefined,
  };
}

function resolvePdfBranding(companyNameOverride?: string): PdfBrandingConfig {
  const snap = loadCachedBrandSnapshot();
  const live = cachedPdfBranding;
  const companyName =
    (companyNameOverride ?? '').trim() ||
    live?.companyName ||
    snap.companyName ||
    snap.applicationDisplayName ||
    'Jasvi ERP';
  return {
    companyName,
    tagline: live?.tagline || snap.tagline || 'Enterprise Resource Planning',
    address: live?.address || snap.address || '',
    phone: live?.phone || snap.phone || '',
    email: live?.email || snap.email || '',
    website: live?.website || snap.website || '',
    gstin: live?.gstin || snap.gstin || '',
    pan: live?.pan || '',
    logoUrl: live?.logoUrl ?? PUBLIC_BRAND_ASSET_URLS.companyLogoFallback,
    signatureUrl: live?.signatureUrl,
  };
}

export async function fetchAllFilteredPages<T>(
  buildUrl: (pageIndexZeroBased: number, size: number) => string,
  maxPages = 50
): Promise<T[]> {
  const collected: T[] = [];
  let pageIndex = 0;
  let totalPages = 1;
  while (pageIndex < totalPages && pageIndex < maxPages) {
    const res = (await apiRequest<{ rows?: T[]; totalPages?: number }>(buildUrl(pageIndex, 200))).data;
    const chunk = res?.rows ?? [];
    collected.push(...chunk);
    totalPages = Math.max(1, res?.totalPages ?? 1);
    if (chunk.length === 0) break;
    pageIndex += 1;
  }
  return collected;
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function joinNonBlank(sep: string, ...values: string[]): string {
  return values.map((v) => v.trim()).filter(Boolean).join(sep);
}

function isNumericColumn(header: string, rows: readonly (readonly unknown[])[], colIdx: number): boolean {
  const h = header.toLowerCase();
  if (
    h.includes('amount') || h.includes('debit') || h.includes('credit') || h.includes('balance') ||
    h.includes('total') || h.includes('qty') || h.includes('quantity') || h.includes('rate') ||
    h.includes('price') || h.includes('tax') || h.includes('gst') || h.includes('paid') ||
    h.includes('pending') || h.includes('value') || h.includes('cost') || h.includes('(₹)') ||
    h.includes('(rs') || h.includes('fee') || h.includes('size')
  ) {
    return true;
  }
  let checked = 0;
  let matched = 0;
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    const val = String(rows[i]?.[colIdx] ?? '').trim();
    if (!val || val === '-' || val === '—') continue;
    checked += 1;
    if (/^(-?₹|Rs\.)/.test(val) || /^[-+]?[0-9,]+(\.[0-9]+)?%?$/.test(val)) {
      matched += 1;
    }
  }
  return checked > 0 && matched === checked;
}

function resolveAbsoluteUrl(relativeOrAbsolute?: string): string {
  if (!relativeOrAbsolute) return '';
  if (/^(https?:|data:|blob:)/i.test(relativeOrAbsolute)) return relativeOrAbsolute;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${relativeOrAbsolute.startsWith('/') ? '' : '/'}${relativeOrAbsolute}`;
  }
  return relativeOrAbsolute;
}

export function recordDownloadTransfer(input: {
  category: string;
  fileFormat: string;
  moduleName: string;
  documentRef?: string;
  entityType?: string;
  entityId?: number;
  fileName: string;
  fileSizeBytes?: number;
  recipient?: string;
  channel?: string;
  status?: string;
  errorMessage?: string;
}): void {
  void apiRequest('/api/downloads', {
    method: 'POST',
    body: {
      category: input.category,
      fileFormat: input.fileFormat,
      moduleName: input.moduleName,
      documentRef: input.documentRef ?? '',
      entityType: input.entityType ?? '',
      entityId: input.entityId ?? null,
      fileName: input.fileName,
      filePath: '',
      fileSizeBytes: input.fileSizeBytes ?? 0,
      recipient: input.recipient ?? '',
      channel: input.channel ?? 'WEB_BROWSER',
      status: input.status ?? 'COMPLETED',
      errorMessage: input.errorMessage ?? '',
      metadataJson: '{}',
    },
  }).catch(() => undefined);
}

export interface BrandedRegisterPdfOptions {
  title: string;
  companyName?: string;
  subtitle?: string;
  headers: readonly string[];
  rows: readonly (readonly unknown[])[];
  moduleName: string;
  kpis?: readonly PdfKpiMetric[];
  brandingOverride?: Partial<PdfBrandingConfig>;
}

export function buildBrandedRegisterPdfHtml(options: BrandedRegisterPdfOptions): string {
  const baseBrand = resolvePdfBranding(options.companyName);
  const brand: PdfBrandingConfig = { ...baseBrand, ...options.brandingOverride };
  const landscape = options.headers.length > 6;
  const contactLine = joinNonBlank('  •  ', brand.phone, brand.email, brand.website);
  const statutoryLine = joinNonBlank(
    '   |   ',
    brand.gstin ? `GSTIN: ${brand.gstin}` : '',
    brand.pan ? `PAN: ${brand.pan}` : ''
  );
  const genDate = formatBusinessDate(new Date());
  const printedAt = formatBusinessDateTime(new Date());

  const rightAligned = options.headers.map((h, c) => isNumericColumn(h, options.rows, c));
  const headCells = options.headers
    .map((h, c) => `<th class="${rightAligned[c] ? 'num' : ''}">${escapeHtml(h)}</th>`)
    .join('');

  const bodyRows =
    options.rows.length === 0
      ? `<tr><td colspan="${Math.max(1, options.headers.length)}" class="empty">No records available for the selected filters.</td></tr>`
      : options.rows
          .map(
            (r) =>
              `<tr>${options.headers
                .map((_, c) => `<td class="${rightAligned[c] ? 'num' : ''}">${escapeHtml(r[c] ?? '')}</td>`)
                .join('')}</tr>`
          )
          .join('');

  const kpiClasses = ['kpi-0', 'kpi-1', 'kpi-2', 'kpi-3', 'kpi-4'];
  const kpiStripHtml =
    options.kpis && options.kpis.length > 0
      ? `<div class="kpi-strip">${options.kpis
          .slice(0, 5)
          .map(
            (k, i) =>
              `<div class="kpi-card ${kpiClasses[i % kpiClasses.length]}"><div class="kpi-label">${escapeHtml(k.label)}</div><div class="kpi-val">${escapeHtml(k.value)}</div></div>`
          )
          .join('')}</div>`
      : '';

  const logoPrimary = resolveAbsoluteUrl(brand.logoUrl);
  const logoFallback = resolveAbsoluteUrl(PUBLIC_BRAND_ASSET_URLS.markFallback);
  const logoHtml = logoPrimary
    ? `<img class="brand-logo" src="${escapeHtml(logoPrimary)}" alt="${escapeHtml(brand.companyName)}" onerror="if(!this.dataset.fb){this.dataset.fb='1';this.src='${escapeHtml(logoFallback)}';}else{this.style.display='none';}" />`
    : '';

  const sigUrl = resolveAbsoluteUrl(brand.signatureUrl);
  const sigImgHtml = sigUrl
    ? `<img class="sig-img" src="${escapeHtml(sigUrl)}" alt="Authorized Signatory" onerror="this.style.display='none';" />`
    : '';

  const safeFooterCompany = escapeHtml(brand.companyName).replace(/"/g, '\\"');
  const safeFooterDate = escapeHtml(genDate).replace(/"/g, '\\"');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(options.title)} — ${escapeHtml(brand.companyName)}</title>
<style>
  @page {
    size: ${landscape ? 'A4 landscape' : 'A4 portrait'};
    margin: 9mm 9mm 14mm 9mm;
    @bottom-left {
      content: "${safeFooterCompany}  |  ${safeFooterDate}";
      font-family: system-ui, -apple-system, Arial, sans-serif;
      font-size: 7.5pt;
      color: #475569;
      border-top: 0.6pt solid #cbd5e1;
      padding-top: 3pt;
      width: 100%;
    }
    @bottom-right {
      content: "Page " counter(page) " of " counter(pages);
      font-family: system-ui, -apple-system, Arial, sans-serif;
      font-size: 7.5pt;
      color: #475569;
      border-top: 0.6pt solid #cbd5e1;
      padding-top: 3pt;
    }
  }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif; margin: 16px; color: #0f172a; background: #ffffff; font-size: 10px; line-height: 1.35; }
  .toolbar { display: flex; justify-content: flex-end; gap: 8px; margin-bottom: 10px; }
  .btn { background: #0f274d; color: #ffffff; border: none; border-radius: 6px; padding: 6px 14px; font-weight: 700; font-size: 11px; cursor: pointer; }
  .btn-ghost { background: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; }
  .banner { display: grid; grid-template-columns: 64% 36%; border: 1px solid #cbd5e1; margin-bottom: 10px; }
  .banner-left { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-top: 3.5px solid #1d4ed8; background: #ffffff; }
  .brand-logo { max-width: 84px; max-height: 48px; object-fit: contain; flex-shrink: 0; }
  .brand-text { min-width: 0; }
  .company-name { font-size: 15px; font-weight: 800; color: #0f274d; margin: 0; }
  .company-tagline { font-size: 9px; font-weight: 600; color: #1d4ed8; margin: 1px 0 3px; }
  .company-meta { font-size: 8.5px; color: #475569; margin: 1px 0; }
  .company-statutory { font-size: 8.5px; font-weight: 700; color: #0f274d; margin: 3px 0 0; }
  .banner-right { background: #0f274d; color: #ffffff; border-top: 3.5px solid #0f274d; padding: 12px 14px; display: flex; flex-direction: column; justify-content: center; text-align: right; }
  .report-title { font-size: 12.5px; font-weight: 800; letter-spacing: 0.03em; margin: 0; text-transform: uppercase; }
  .report-subtitle { font-size: 9px; color: #bfdbfe; margin: 3px 0 0; }
  .report-meta { font-size: 8.2px; color: #e2e8f0; margin: 4px 0 0; }
  .report-count { font-size: 8px; color: #94a3b8; margin: 1px 0 0; }
  .kpi-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 6px; margin-bottom: 10px; }
  .kpi-card { border: 1px solid #cbd5e1; border-left-width: 3px; padding: 6px 9px; }
  .kpi-0 { background: #eff6ff; border-left-color: #1d4ed8; } .kpi-0 .kpi-val { color: #1d4ed8; }
  .kpi-1 { background: #ecfdf5; border-left-color: #059669; } .kpi-1 .kpi-val { color: #059669; }
  .kpi-2 { background: #fffbeb; border-left-color: #d97706; } .kpi-2 .kpi-val { color: #d97706; }
  .kpi-3 { background: #fef2f2; border-left-color: #dc2626; } .kpi-3 .kpi-val { color: #dc2626; }
  .kpi-4 { background: #f5f3ff; border-left-color: #6d28d9; } .kpi-4 .kpi-val { color: #6d28d9; }
  .kpi-label { font-size: 7.5px; font-weight: 700; text-transform: uppercase; color: #475569; }
  .kpi-val { font-size: 12px; font-weight: 800; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 8.5px; margin-bottom: 10px; }
  thead { display: table-header-group; }
  th { background: #0f274d; color: #ffffff; border: 0.6px solid #0f274d; padding: 5.5px 6px; text-align: left; font-weight: 700; }
  td { border: 0.5px solid #cbd5e1; padding: 4.5px 6px; text-align: left; vertical-align: top; word-break: break-word; }
  tbody tr:nth-child(even) td { background: #f8fafc; }
  th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  td.empty { text-align: center; padding: 16px; color: #475569; background: #f8fafc; }
  .sig-box { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 14px; page-break-inside: avoid; }
  .sig-note { font-size: 8px; color: #475569; }
  .sig-right { text-align: right; }
  .sig-img { max-width: 110px; max-height: 40px; object-fit: contain; display: block; margin-left: auto; margin-bottom: 3px; }
  .sig-for { font-size: 8.8px; font-weight: 700; color: #0f274d; }
  .sig-role { font-size: 7.8px; color: #475569; }
  .screen-footer { display: flex; justify-content: space-between; border-top: 0.8px solid #cbd5e1; margin-top: 14px; padding-top: 6px; font-size: 8px; color: #475569; }
  @media print {
    body { margin: 0; }
    .toolbar, .screen-footer { display: none !important; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <button class="btn" onclick="window.print()">Print / Save PDF</button>
    <button class="btn btn-ghost" onclick="window.close()">Close</button>
  </div>
  <header class="banner">
    <div class="banner-left">
      ${logoHtml}
      <div class="brand-text">
        <div class="company-name">${escapeHtml(brand.companyName)}</div>
        ${brand.tagline ? `<div class="company-tagline">${escapeHtml(brand.tagline)}</div>` : ''}
        ${brand.address ? `<div class="company-meta">${escapeHtml(brand.address)}</div>` : ''}
        ${contactLine ? `<div class="company-meta">${escapeHtml(contactLine)}</div>` : ''}
        ${statutoryLine ? `<div class="company-statutory">${escapeHtml(statutoryLine)}</div>` : ''}
      </div>
    </div>
    <div class="banner-right">
      <div class="report-title">${escapeHtml(options.title)}</div>
      ${options.subtitle ? `<div class="report-subtitle">${escapeHtml(options.subtitle)}</div>` : ''}
      <div class="report-meta">Generated: ${escapeHtml(printedAt)}</div>
      <div class="report-count">Records: ${options.rows.length}</div>
    </div>
  </header>
  ${kpiStripHtml}
  <table>
    <thead><tr>${headCells}</tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
  <section class="sig-box">
    <div class="sig-note">System-generated financial / register statement from ${escapeHtml(brand.companyName)}.</div>
    <div class="sig-right">
      ${sigImgHtml}
      <div class="sig-for">For ${escapeHtml(brand.companyName)}</div>
      <div class="sig-role">Authorized Signatory</div>
    </div>
  </section>
  <footer class="screen-footer">
    <span>${escapeHtml(brand.companyName)} &nbsp;|&nbsp; ${escapeHtml(genDate)}</span>
    <span>Generated via Jasvi ERP • Ready for Print / Save as PDF</span>
  </footer>
</body>
</html>`;
}

export function openPrintableRegisterPdf(options: BrandedRegisterPdfOptions): void {
  const html = buildBrandedRegisterPdfHtml(options);
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
  window.open(url, '_blank', 'noopener');
  recordDownloadTransfer({
    category: 'EXPORT',
    fileFormat: 'PDF',
    moduleName: options.moduleName,
    documentRef: options.title,
    fileName: `${options.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`,
    status: 'COMPLETED',
  });
}
