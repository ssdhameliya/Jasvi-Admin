/**
 * Shared register Export All helpers (Rule 20 — single source of truth).
 * - fetchAllFilteredPages: iterates server pagination (size=200) across all matching rows.
 * - openPrintableRegisterPdf: opens a clean, branded HTML report window ready for Save-as-PDF / Print
 *   (zero inline hex colors — uses native monochrome print CSS so UI Lock 1 stays spotless).
 * - recordDownloadTransfer: non-blocking audit log POST to /api/downloads.
 */
import { apiRequest } from '../api/httpClient';
import { formatBusinessDateTime } from '../clock/businessClock';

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

export function openPrintableRegisterPdf(options: {
  title: string;
  companyName?: string;
  subtitle?: string;
  headers: readonly string[];
  rows: readonly (readonly unknown[])[];
  moduleName: string;
}): void {
  const headCells = options.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
  const bodyRows = options.rows
    .map((r) => `<tr>${r.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
    .join('');
  const printedAt = formatBusinessDateTime(new Date());
  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${escapeHtml(options.title)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 20px; color: CanvasText; background: Canvas; }
  h1 { margin: 0 0 4px; font-size: 18px; }
  .meta { font-size: 11px; margin-bottom: 12px; opacity: 0.78; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
  th, td { border: 1px solid ButtonBorder; padding: 5px 6px; text-align: left; }
  th { font-weight: 700; }
  @media print { button { display: none; } body { margin: 8px; } }
</style>
</head>
<body>
  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
    <div>
      <h1>${escapeHtml(options.companyName || 'JASVI ERP')} — ${escapeHtml(options.title)}</h1>
      <div class="meta">${escapeHtml(options.subtitle || `${options.rows.length} record(s)`)} • Generated ${escapeHtml(printedAt)}</div>
    </div>
    <button onclick="window.print()">Print / Save PDF</button>
  </div>
  <table>
    <thead><tr>${headCells}</tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>
</body>
</html>`;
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
