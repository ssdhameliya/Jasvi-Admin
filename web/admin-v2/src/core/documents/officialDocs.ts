import { fetchAuthenticatedBlob, downloadAuthenticatedFile, type SniffedMime } from '../api/httpClient';
import { recordDownloadTransfer } from '../export/exportRegister';

export interface RenderedDocument {
  blobUrl: string;
  filename: string;
  mime: SniffedMime;
  bytes: number;
}

export function buildDocumentRenderUrl(
  type: 'SALE' | 'PURCHASE' | 'QUOTATION' | 'SALES_RETURN' | 'PURCHASE_RETURN' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PAYMENT_RECEIPT',
  docNumber: string,
  format: 'PDF' | 'XLSX' = 'PDF'
): string {
  const params = new URLSearchParams({ type, number: docNumber, format });
  return `/api/documents/render?${params.toString()}`;
}

export async function fetchOfficialDocument(
  endpoint: string,
  fallbackFilename = 'document.pdf',
  signal?: AbortSignal
): Promise<RenderedDocument> {
  const res = await fetchAuthenticatedBlob(endpoint, fallbackFilename, signal);
  return {
    blobUrl: res.blobUrl,
    filename: res.filename,
    mime: res.mime,
    bytes: res.bytes,
  };
}

export async function downloadOfficialDocument(
  type: Parameters<typeof buildDocumentRenderUrl>[0],
  docNumber: string,
  format: 'PDF' | 'XLSX' = 'PDF',
  signal?: AbortSignal
): Promise<RenderedDocument> {
  const ext = format === 'XLSX' ? 'xlsx' : 'pdf';
  const safeName = `${type.toLowerCase()}-${docNumber.replace(/[^a-zA-Z0-9._-]/g, '_')}.${ext}`;
  const res = await downloadAuthenticatedFile(buildDocumentRenderUrl(type, docNumber, format), safeName, signal);
  recordDownloadTransfer({
    category: 'EXPORT',
    fileFormat: format,
    moduleName: type,
    documentRef: docNumber,
    entityType: type,
    fileName: res.filename,
    fileSizeBytes: res.bytes,
    status: 'COMPLETED',
  });
  return {
    blobUrl: res.blobUrl,
    filename: res.filename,
    mime: res.mime,
    bytes: res.bytes,
  };
}
