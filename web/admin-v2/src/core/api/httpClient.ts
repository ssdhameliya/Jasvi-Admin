import { ErpApiError, mapApiOutcome, type MappedApiOutcome, type ServerEnvelope } from './errorMapper';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB guard

export interface ApiHooks {
  getAccessToken?: () => string | null;
  getClientHeaders?: () => Record<string, string>;
  onReauthRequired?: () => void;
  onChannelRevoked?: (message: string) => void;
  onMakerCheckerStaged?: (outcome: MappedApiOutcome) => void;
}

let activeHooks: ApiHooks = {};

export function configureHttpClient(hooks: ApiHooks): void {
  activeHooks = { ...activeHooks, ...hooks };
}

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RequestOptions {
  method?: HttpMethod;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface ApiResult<T> {
  data: T;
  status: number;
  staged?: MappedApiOutcome;
}

function buildHeaders(extra?: Record<string, string>, isJson = true): Headers {
  const headers = new Headers(extra);
  const clientHeaders = activeHooks.getClientHeaders?.();
  if (clientHeaders) {
    Object.entries(clientHeaders).forEach(([k, v]) => {
      if (!headers.has(k) && v) headers.set(k, v);
    });
  }
  if (isJson && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = activeHooks.getAccessToken?.();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  return headers;
}

async function parseErrorEnvelope(resp: Response): Promise<Partial<ServerEnvelope>> {
  try {
    return (await resp.json()) as Partial<ServerEnvelope>;
  } catch {
    return { status: resp.status, message: resp.statusText || 'Request failed' };
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
  const method = options.method ?? 'GET';
  const hasBody = options.body !== undefined;
  const resp = await fetch(path, {
    method,
    headers: buildHeaders(options.headers, hasBody),
    body: hasBody ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    credentials: 'same-origin',
  });

  if (resp.status === 202) {
    const payload = await parseErrorEnvelope(resp);
    const staged = mapApiOutcome({ ...payload, status: 202 }, 202);
    activeHooks.onMakerCheckerStaged?.(staged);
    return { data: payload as T, status: 202, staged };
  }

  if (!resp.ok) {
    const envelope = await parseErrorEnvelope(resp);
    const errCode = String((envelope as Record<string, unknown>).error ?? envelope.code ?? '');
    if (resp.status === 403 && (errCode === 'WEB_ACCESS_REVOKED_MID_SESSION' || errCode === 'MOBILE_ACCESS_REVOKED_MID_SESSION')) {
      activeHooks.onChannelRevoked?.(
        envelope.message || 'Your Web Admin Portal access has been revoked. You have been signed out.'
      );
    }
    const mapped = mapApiOutcome(envelope, resp.status);
    if (mapped.action === 'REAUTH_MODAL') {
      activeHooks.onReauthRequired?.();
    }
    throw new ErpApiError(mapped);
  }

  if (resp.status === 204) {
    return { data: undefined as T, status: 204 };
  }
  const text = await resp.text();
  const data = (text ? JSON.parse(text) : undefined) as T;
  return { data, status: resp.status };
}

export async function uploadBinary(
  path: string,
  file: Blob,
  filename: string,
  rowVersion?: number,
  signal?: AbortSignal,
  method: 'PUT' | 'POST' = 'PUT'
): Promise<ApiResult<unknown>> {
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ErpApiError(
      mapApiOutcome({ status: 400, code: 'BAD_REQUEST', message: 'File exceeds the 25 MB upload limit.' }, 400)
    );
  }
  const url = new URL(path, window.location.origin);
  url.searchParams.set('filename', filename);
  if (rowVersion !== undefined) {
    url.searchParams.set('rowVersion', String(rowVersion));
  }
  const resp = await fetch(`${url.pathname}${url.search}`, {
    method,
    headers: buildHeaders({ 'Content-Type': 'application/octet-stream' }, false),
    body: file,
    signal,
    credentials: 'same-origin',
  });
  if (!resp.ok) {
    throw new ErpApiError(mapApiOutcome(await parseErrorEnvelope(resp), resp.status));
  }
  const data = await resp.json().catch(() => undefined);
  return { data, status: resp.status };
}

export type SniffedMime = 'application/pdf' | 'image/png' | 'image/jpeg' | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' | 'application/octet-stream';

export function sniffMagicBytes(bytes: Uint8Array): SniffedMime {
  if (bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'application/pdf';
  }
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  return 'application/octet-stream';
}

export function decodeAttachmentFilename(headers: Headers, fallback = 'document.bin'): string {
  const custom = headers.get('X-Attachment-Name');
  if (custom) return custom;
  const cd = headers.get('Content-Disposition') ?? '';
  const utfMatch = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(cd);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim());
    } catch {
      return utfMatch[1].trim();
    }
  }
  const plainMatch = /filename\s*=\s*"?([^";]+)"?/i.exec(cd);
  return plainMatch?.[1]?.trim() || fallback;
}

export interface BinaryFetchResult {
  blob: Blob;
  blobUrl: string;
  filename: string;
  mime: SniffedMime;
  bytes: number;
}

export async function fetchAuthenticatedBlob(
  path: string,
  fallbackFilename = 'document.bin',
  signal?: AbortSignal
): Promise<BinaryFetchResult> {
  const resp = await fetch(path, {
    method: 'GET',
    headers: buildHeaders(undefined, false),
    signal,
    credentials: 'same-origin',
  });
  if (!resp.ok) {
    const mapped = mapApiOutcome(await parseErrorEnvelope(resp), resp.status);
    if (mapped.action === 'REAUTH_MODAL') {
      activeHooks.onReauthRequired?.();
    }
    throw new ErpApiError(mapped);
  }
  const ab = await resp.arrayBuffer();
  const mime = sniffMagicBytes(new Uint8Array(ab.slice(0, 8)));
  const contentType = mime !== 'application/octet-stream' ? mime : (resp.headers.get('Content-Type') || 'application/octet-stream');
  const blob = new Blob([ab], { type: contentType });
  return {
    blob,
    blobUrl: URL.createObjectURL(blob),
    filename: decodeAttachmentFilename(resp.headers, fallbackFilename),
    mime,
    bytes: ab.byteLength,
  };
}

export async function downloadAuthenticatedFile(
  path: string,
  fallbackFilename = 'document.bin',
  signal?: AbortSignal
): Promise<BinaryFetchResult> {
  const result = await fetchAuthenticatedBlob(path, fallbackFilename, signal);
  const a = document.createElement('a');
  a.href = result.blobUrl;
  a.download = result.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(result.blobUrl), 60_000);
  return result;
}
