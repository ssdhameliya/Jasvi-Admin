import { useEffect, useState } from 'react';
import { ErpButton, ErpFileButton, ErpIcon } from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../../core/api/httpClient';

interface AssetCardProps {
  title: string;
  purpose: string;
  resourceType?: string;
  resourceKey: string;
  configuredPath?: string;
  emptyText: string;
  onUploaded?: (key: string) => void;
  onRemoved?: () => void;
}

const ASSET_ALIASES: Record<string, string> = {
  'company.logoPath': 'invoice.header.logo',
  'company.signaturePath': 'invoice.digital.seal',
  'payment.qrImagePath': 'payment.upi.qr',
  'application.brandImagePath': 'application.banner',
  'application.markImagePath': 'application.mark',
  'application.backgroundImagePath': 'application.background',
};

const MAX_BYTES = 10 * 1024 * 1024;
const WARN_BYTES = 5 * 1024 * 1024;

export function AssetCard({
  title,
  purpose,
  resourceType = 'BUSINESS_ASSET',
  resourceKey,
  configuredPath,
  emptyText,
  onUploaded,
  onRemoved,
}: AssetCardProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fileName, setFileName] = useState<string>(configuredPath || 'No image selected');
  const { pushToast } = useToast();

  useEffect(() => {
    setFileName(configuredPath || 'No image selected');
  }, [configuredPath]);

  useEffect(() => {
    let active = true;
    let localUrl: string | null = null;
    fetchAuthenticatedBlob(`/api/authority/resources/${encodeURIComponent(resourceType)}/${encodeURIComponent(resourceKey)}`, resourceKey)
      .then((res) => {
        if (!active) {
          URL.revokeObjectURL(res.blobUrl);
          return;
        }
        localUrl = res.blobUrl;
        setPreviewUrl(res.blobUrl);
        if (res.filename) setFileName(res.filename);
      })
      .catch(() => {
        // Optional asset not yet uploaded on server
      });
    return () => {
      active = false;
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [resourceType, resourceKey]);

  const handleUpload = async (file: File) => {
    const ext = file.name.toLowerCase();
    const isPngOrJpeg =
      file.type === 'image/png' ||
      file.type === 'image/jpeg' ||
      ext.endsWith('.png') ||
      ext.endsWith('.jpg') ||
      ext.endsWith('.jpeg');
    if (!isPngOrJpeg) {
      pushToast({ tone: 'danger', title: 'Unsupported Image Format', body: 'Upload a PNG or JPEG image.' });
      return;
    }
    if (file.size === 0) {
      pushToast({ tone: 'danger', title: 'Empty File', body: 'Selected image file is empty.' });
      return;
    }
    if (file.size > MAX_BYTES) {
      pushToast({ tone: 'danger', title: 'Image Too Large', body: 'Maximum allowed image size is 10 MB.' });
      return;
    }
    if (file.size > WARN_BYTES) {
      pushToast({ tone: 'warning', title: 'Large Image Notice', body: `${(file.size / (1024 * 1024)).toFixed(1)} MB — recommended under 5 MB for faster loading.` });
    }
    setBusy(true);
    try {
      await uploadBinary(
        `/api/authority/resources/${encodeURIComponent(resourceType)}/${encodeURIComponent(resourceKey)}`,
        file,
        file.name,
        undefined,
        undefined,
        'PUT'
      );
      const aliasKey = ASSET_ALIASES[resourceKey];
      const refVal = `server-resource:${resourceKey}`;
      if (aliasKey) {
        void apiRequest(`/api/support/settings/${encodeURIComponent(aliasKey)}`, { method: 'PUT', body: { value: refVal } }).catch(() => undefined);
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      const nextUrl = URL.createObjectURL(file);
      setPreviewUrl(nextUrl);
      setFileName(file.name);
      onUploaded?.(refVal);
      pushToast({ tone: 'success', title: `${title} uploaded`, body: file.name });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: `Failed to upload ${title}`,
        body: err instanceof Error ? err.message : 'Server resource endpoint unavailable',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    try {
      await apiRequest(`/api/authority/resources/${encodeURIComponent(resourceType)}/${encodeURIComponent(resourceKey)}`, {
        method: 'DELETE',
      });
      const aliasKey = ASSET_ALIASES[resourceKey];
      if (aliasKey) {
        void apiRequest(`/api/support/settings/${encodeURIComponent(aliasKey)}`, { method: 'PUT', body: { value: '' } }).catch(() => undefined);
      }
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setFileName('No image selected');
      onRemoved?.();
      pushToast({ tone: 'info', title: `${title} removed` });
    } catch (err) {
      pushToast({
        tone: 'danger',
        title: `Failed to remove ${title}`,
        body: err instanceof Error ? err.message : 'Error removing image',
      });
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = () => {
    if (previewUrl) {
      window.open(previewUrl, '_blank', 'noopener,noreferrer');
    } else {
      pushToast({ tone: 'info', title: title, body: emptyText });
    }
  };

  return (
    <div className="erp-settings-subcard flex flex-col gap-2">
      <div className="flex items-center gap-1.5 font-semibold text-xs">
        <ErpIcon name="attachment" size={13} tone="purple" />
        <span>{title}</span>
      </div>
      <div className="erp-field-hint">{purpose}</div>
      <div className="erp-asset-preview">
        {previewUrl ? (
          <img src={previewUrl} alt={title} />
        ) : (
          <div className="flex flex-col items-center gap-1 erp-fg-neutral text-xs">
            <ErpIcon name="folder" size={20} tone="neutral" />
            <span>{emptyText}</span>
          </div>
        )}
      </div>
      <div className="erp-field-hint erp-mono truncate" title={fileName}>{fileName}</div>
      <div className="flex flex-wrap gap-2">
        <ErpFileButton accept="image/png,image/jpeg" onFile={handleUpload} disabled={busy} label="Add / Replace" roleVariant="primary" icon="import" />
        <ErpButton roleVariant="secondary" size="sm" icon="view" disabled={busy || !previewUrl} onClick={handlePreview}>
          Preview
        </ErpButton>
        <ErpButton roleVariant="delete" size="sm" icon="delete" disabled={busy || !previewUrl} onClick={() => void handleRemove()}>
          Remove
        </ErpButton>
      </div>
    </div>
  );
}
