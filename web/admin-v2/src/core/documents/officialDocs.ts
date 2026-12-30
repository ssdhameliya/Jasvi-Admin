import { decodeAttachmentFilename, sniffMagicBytes, type SniffedMime } from '../api/httpClient';

export interface RenderedDocument {
  blobUrl: string;
  filename: string;
  mime: SniffedMime;
  bytes: number;
}

export async function fetchOfficialDocument(
  endpoint: string,
  signal?: AbortSignal
): Promise<RenderedDocument> {
  const resp = await fetch(endpoint, { signal, credentials: 'same-origin' });
  if (!resp.ok) {
    throw new Error(`Document render failed (${resp.status})`);
  }
  const ab = await resp.arrayBuffer();
  const mime = sniffMagicBytes(new Uint8Array(ab.slice(0, 8)));
  const blob = new Blob([ab], { type: mime });
  return {
    blobUrl: URL.createObjectURL(blob),
    filename: decodeAttachmentFilename(resp.headers, 'document.pdf'),
    mime,
    bytes: ab.byteLength,
  };
}
