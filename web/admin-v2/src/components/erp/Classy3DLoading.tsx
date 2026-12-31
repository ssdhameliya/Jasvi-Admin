import { useEffect, useRef, useState } from 'react';
import { useIsFetching, useIsMutating, type Query } from '@tanstack/react-query';
import { Inbox } from 'lucide-react';

/**
 * Silent background polling query prefixes excluded from the global 3D frosted gyro overlay
 * so live badges, chat polling, remote QR checks, and telemetry never lock the workspace.
 */
const SILENT_POLL_KEYS: readonly (readonly string[])[] = [
  ['insights', 'shell-counts'],
  ['maker-checker', 'summary', 'shell'],
  ['chat', 'directory'],
  ['chat', 'messages'],
  ['remote-access', 'status'],
  ['system', 'telemetry'],
];

const SHOW_DELAY_MS = 180;
const MIN_DISPLAY_MS = 450;

function isSilentPollQuery(query: Query): boolean {
  const key = query.queryKey;
  if (!Array.isArray(key)) return false;
  return SILENT_POLL_KEYS.some((prefix) => prefix.every((part, idx) => key[idx] === part));
}

export function Classy3DTableSkeleton({
  title = 'Loading Enterprise Data…',
  subtitle = 'Synchronizing authoritative records…',
  rows = 5,
}: {
  title?: string;
  subtitle?: string;
  rows?: number;
}) {
  const rowList = Array.from({ length: rows }, (_, i) => i);

  return (
    <div className="erp-skel-root" role="status" aria-live="polite" aria-label={title}>
      <div className="erp-skel-pill">
        <span className="erp-skel-dot" aria-hidden="true" />
        <div>
          <div className="erp-skel-title">{title}</div>
          <div className="erp-skel-sub">{subtitle}</div>
        </div>
      </div>

      <div className="erp-skel-card" aria-hidden="true">
        <div className="erp-skel-row erp-skel-row-head">
          <div className="erp-skel-bar erp-skel-bar-lg" />
          <div className="erp-skel-bar erp-skel-bar-lg" />
          <div className="erp-skel-bar erp-skel-bar-lg" />
          <div className="erp-skel-bar erp-skel-bar-lg" />
          <div className="erp-skel-bar erp-skel-bar-lg" />
          <div className="erp-skel-bar erp-skel-bar-lg" />
          <div className="erp-skel-bar erp-skel-bar-lg" />
          <div className="erp-skel-bar erp-skel-bar-lg" />
        </div>
        {rowList.map((idx) => (
          <div key={idx} className={`erp-skel-row ${idx % 2 === 0 ? 'erp-skel-row-even' : ''}`}>
            <div className="erp-skel-bar" />
            <div className="erp-skel-bar" />
            <div className={`erp-skel-bar erp-skel-pill-badge ${idx % 2 === 0 ? 'erp-skel-badge-sky' : 'erp-skel-badge-emerald'}`} />
            <div className="erp-skel-bar" />
            <div className="erp-skel-bar" />
            <div className="erp-skel-bar erp-skel-pill-badge erp-skel-badge-amber" />
            <div className="erp-skel-bar erp-skel-pill-badge erp-skel-badge-emerald" />
            <div className="erp-skel-bar" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Classy3DLoadingOverlay({
  open,
  title = 'Refreshing records…',
  subtitle = 'Jasvi Cloud ERP • Please wait',
}: {
  open: boolean;
  title?: string;
  subtitle?: string;
}) {
  if (!open) return null;

  return (
    <div className="erp-loading-overlay" role="status" aria-live="polite" aria-busy="true">
      <div className="erp-loading-card">
        <div className="erp-loading-gyro" aria-hidden="true">
          <div className="erp-loading-halo" />
          <div className="erp-loading-ring-outer" />
          <div className="erp-loading-ring-inner" />
        </div>
        <div className="text-center">
          <div className="erp-loading-title">{title}</div>
          <div className="erp-loading-sub">{subtitle}</div>
        </div>
      </div>
    </div>
  );
}

export function Classy3DEmptyState({
  message = 'No records match the current filters.',
  hint = 'Try adjusting filters or click Refresh to load latest records.',
}: {
  message?: string;
  hint?: string;
}) {
  return (
    <div className="erp-empty-state">
      <div className="erp-empty-icon" aria-hidden="true">
        <Inbox size={22} />
      </div>
      <div className="erp-empty-title">{message}</div>
      <div className="erp-empty-sub">{hint}</div>
    </div>
  );
}

/**
 * Global React Query observer mirroring Desktop LoadingOverlayHelper + UiTaskExecutor.
 * Automatically renders the 3D frosted gyro overlay on foreground fetches, refreshes,
 * filter/page reloads, and save/delete mutations while skipping silent polling queries.
 */
export function GlobalClassyLoadingOverlay() {
  const fetchingCount = useIsFetching({ predicate: (q) => !isSilentPollQuery(q) });
  const mutatingCount = useIsMutating();
  const isActive = fetchingCount + mutatingCount > 0;

  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef<number>(0);
  const showTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isActive) {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (!visible && showTimerRef.current === null) {
        showTimerRef.current = window.setTimeout(() => {
          showTimerRef.current = null;
          shownAtRef.current = Date.now();
          setVisible(true);
        }, SHOW_DELAY_MS);
      }
    } else {
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
      if (visible && hideTimerRef.current === null) {
        const elapsed = Date.now() - shownAtRef.current;
        const remaining = Math.max(0, MIN_DISPLAY_MS - elapsed);
        hideTimerRef.current = window.setTimeout(() => {
          hideTimerRef.current = null;
          setVisible(false);
        }, remaining);
      }
    }
  }, [isActive, visible]);

  useEffect(() => {
    return () => {
      if (showTimerRef.current !== null) window.clearTimeout(showTimerRef.current);
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
    };
  }, []);

  const title = mutatingCount > 0 ? 'Processing request…' : 'Refreshing records…';
  return <Classy3DLoadingOverlay open={visible} title={title} />;
}
