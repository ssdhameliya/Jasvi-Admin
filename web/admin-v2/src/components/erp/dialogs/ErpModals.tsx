import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { ErpButton, ErpIcon, StatusBadge } from '../ErpControls';
import type { IconKey, SemanticTone } from '../../../core/ui/iconRegistry';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'workspace';

/** 13 canonical semantic dialog tones matching Jasvi-Desktop app-dialog.css */
export type DialogSemanticTone =
  | 'bank'
  | 'complete'
  | 'confirmation'
  | 'delete'
  | 'error'
  | 'inspect'
  | 'mapping'
  | 'notification'
  | 'report'
  | 'restore'
  | 'security'
  | 'unsaved'
  | 'warning';

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function ErpProgressBar({ percent, tone }: { percent: number; tone?: 'primary' | 'success' | 'warning' | 'danger' }) {
  const safe = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const fillClass =
    tone === 'success' || safe >= 100
      ? 'erp-live-progress-bar-success'
      : tone === 'danger'
        ? 'erp-live-progress-bar-danger'
        : tone === 'warning'
          ? 'erp-live-progress-bar-warning'
          : 'erp-live-progress-bar-primary';
  return (
    <div className="erp-live-progress-track">
      <div className={`erp-live-progress-bar ${fillClass}`} style={{ width: `${safe}%` }} />
    </div>
  );
}

function clampOffsetToViewport(
  el: HTMLDivElement | null,
  next: { x: number; y: number }
): { x: number; y: number } {
  if (!el || typeof window === 'undefined') return next;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rect = el.getBoundingClientRect();
  const maxX = Math.max(0, (vw - rect.width) / 2 - 8);
  const maxY = Math.max(0, (vh - rect.height) / 2 - 8);
  return {
    x: Math.max(-maxX, Math.min(maxX, next.x)),
    y: Math.max(-maxY, Math.min(maxY, next.y)),
  };
}

export function ModalFrame({
  open,
  title,
  subtitle,
  icon,
  tone,
  kicker,
  size = 'md',
  onClose,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: IconKey;
  tone?: DialogSemanticTone;
  kicker?: string;
  size?: ModalSize;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [maximized, setMaximized] = useState(false);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setOffset({ x: 0, y: 0 });
    setMaximized(false);
    prevFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = window.setTimeout(() => {
      const first = modalRef.current?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      first?.focus();
    }, 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === 'Tab' && modalRef.current) {
        const focusables = Array.from(modalRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (node) => node.offsetParent !== null
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (e.shiftKey) {
          if (document.activeElement === first || !modalRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !modalRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    const onResize = () => {
      setOffset((prev) => clampOffsetToViewport(modalRef.current, prev));
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      prevFocusRef.current?.focus();
    };
  }, [open, onClose]);

  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (maximized) return;
    if ((e.target as HTMLElement | null)?.closest('button, a, input, select')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, baseX: offset.x, baseY: offset.y };
  };

  const onHeaderPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    const raw = {
      x: dragRef.current.baseX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.baseY + (e.clientY - dragRef.current.startY),
    };
    setOffset(clampOffsetToViewport(modalRef.current, raw));
  };

  const onHeaderPointerUp = () => {
    dragRef.current = null;
  };

  if (!open) return null;
  const sizeClass =
    size === 'sm'
      ? 'erp-modal-sm'
      : size === 'workspace'
        ? 'erp-modal-workspace'
        : size === 'xl'
          ? 'erp-modal-xl'
          : size === 'lg'
            ? 'erp-modal-lg'
            : 'erp-modal-md';
  const semanticClass = tone ? `erp-modal-semantic-${tone}` : '';

  return (
    <div
      className="erp-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        className={`erp-modal ${sizeClass} ${semanticClass} ${maximized ? 'erp-modal-maximized' : ''}`.trim()}
        style={maximized || (offset.x === 0 && offset.y === 0) ? undefined : { transform: `translate(${offset.x}px, ${offset.y}px)` }}
      >
        {tone ? <div className="erp-modal-accent" aria-hidden="true" /> : null}
        <header
          className="erp-modal-header"
          onPointerDown={onHeaderPointerDown}
          onPointerMove={onHeaderPointerMove}
          onPointerUp={onHeaderPointerUp}
          onPointerCancel={onHeaderPointerUp}
          onDoubleClick={() => {
            if (size !== 'sm') setMaximized((m) => !m);
          }}
        >
          <div className="erp-modal-title-group">
            {icon ? (
              <div className={`erp-modal-icon-box ${tone && size === 'sm' ? 'erp-modal-icon-box-lg' : ''}`.trim()}>
                <ErpIcon name={icon} size={tone && size === 'sm' ? 22 : 18} />
              </div>
            ) : null}
            <div className="erp-modal-title-stack">
              {kicker ? <div className="erp-modal-kicker">{kicker}</div> : null}
              <h2 className={`erp-modal-title ${tone && size === 'sm' ? 'erp-modal-title-lg' : ''}`.trim()}>{title}</h2>
              {subtitle ? <div className="erp-modal-subtitle">{subtitle}</div> : null}
            </div>
          </div>
          <div className="erp-modal-header-actions">
            {size !== 'sm' ? (
              <ErpButton
                roleVariant="ghost"
                size="sm"
                className="erp-modal-close"
                aria-label={maximized ? 'Restore dialog size' : 'Maximize dialog'}
                onClick={() => setMaximized((m) => !m)}
              >
                {maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </ErpButton>
            ) : null}
            <ErpButton roleVariant="ghost" size="sm" className="erp-modal-close" aria-label="Close modal" onClick={onClose}>
              <X size={15} />
            </ErpButton>
          </div>
        </header>
        <div className="erp-modal-body">{children}</div>
        {footer ? <footer className="erp-modal-footer">{footer}</footer> : null}
      </div>
    </div>
  );
}

/**
 * 1:1 Web parity with Jasvi-Desktop LiveOperationDialog.java:
 * - Animated indeterminate / determinate progress bar
 * - Live ticking 00:00 elapsed timer
 * - Real-time Step X/N stage indicator
 * - Rolling 4-line activity log box
 * - Cancel / Done footer
 */
export function LiveOperationModal({
  open,
  title,
  stage,
  stageLabels = ['1. Prepare', '2. Transmit / Process', '3. Result Summary'],
  statusMessage,
  progressPercent,
  logs = [],
  statusLabel,
  failed = false,
  onRetry,
  onCancel,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  stage: 1 | 2 | 3;
  stageLabels?: readonly [string, string, string];
  statusMessage: string;
  progressPercent?: number;
  logs?: readonly string[];
  statusLabel?: string;
  failed?: boolean;
  onRetry?: () => void;
  onCancel?: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!open) return;
    setElapsedSec(0);
    if (stage === 3) return;
    const start = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [open, stage === 3]); // eslint-disable-line react-hooks/exhaustive-deps

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');
  const visibleLogs = logs.length > 0 ? logs.slice(-4) : [statusMessage];
  const isIndeterminate = progressPercent === undefined && stage < 3;
  const resolvedStatus = statusLabel ?? (failed ? 'Failed' : stage === 3 ? 'Completed' : 'In Progress');
  const safePct = Math.min(100, Math.max(0, progressPercent ?? (stage === 3 ? 100 : 0)));
  const barToneClass = failed
    ? 'erp-live-progress-bar-danger'
    : stage === 3
      ? 'erp-live-progress-bar-success'
      : 'erp-live-progress-bar-primary';

  return (
    <ModalFrame
      open={open}
      size="sm"
      tone={failed ? 'error' : stage === 3 ? 'complete' : 'notification'}
      kicker={failed ? 'OPERATION FAILED' : stage === 3 ? 'COMPLETED' : 'IN PROGRESS'}
      title={title}
      icon="activity"
      onClose={onClose}
      footer={
        stage < 3 && onCancel ? (
          <ErpButton roleVariant="ghost" onClick={onCancel}>
            Cancel
          </ErpButton>
        ) : (
          <div className="flex items-center gap-2">
            {failed && onRetry ? (
              <ErpButton roleVariant="primary" icon="refresh" onClick={onRetry}>
                Retry
              </ErpButton>
            ) : null}
            <ErpButton roleVariant={failed ? 'delete' : stage === 3 ? 'save' : 'secondary'} onClick={onClose}>
              {failed ? 'Close' : stage === 3 ? 'Done' : 'Close'}
            </ErpButton>
          </div>
        )
      }
    >
      <div className="erp-stage-pills">
        {stageLabels.map((label, idx) => {
          const num = idx + 1;
          const state = num < stage ? 'done' : num === stage ? 'active' : 'pending';
          return (
            <div key={label} className="erp-stage-pill" data-state={state}>
              {label}
            </div>
          );
        })}
      </div>
      <p className={`erp-live-status-msg ${failed ? 'erp-live-status-msg-danger' : ''}`.trim()}>
        {statusMessage}
      </p>
      <div className="erp-live-progress-track">
        {isIndeterminate ? (
          <div className="erp-live-progress-bar erp-live-progress-indeterminate" />
        ) : (
          <div className={`erp-live-progress-bar ${barToneClass}`} style={{ width: `${safePct}%` }} />
        )}
      </div>
      <div className="erp-live-meta-row">
        <span className="erp-mono">{mins}:{secs} elapsed</span>
        <StatusBadge status={resolvedStatus} tone={failed ? 'danger' : stage === 3 ? 'success' : 'info'} />
      </div>
      <div className="erp-live-log-box">
        {visibleLogs.map((entry, idx) => (
          <div key={`${idx}-${entry}`}>• {entry}</div>
        ))}
      </div>
      {children ? <div className="erp-live-extra">{children}</div> : null}
    </ModalFrame>
  );
}

export interface InspectorTab {
  id: string;
  label: string;
  icon: IconKey;
  badge?: string | number;
  content: ReactNode;
}

export interface InspectorOverviewCard {
  label: string;
  value: string;
  tone: SemanticTone;
  icon: IconKey;
}

export interface InspectorDockAction {
  id: string;
  label: string;
  icon: IconKey;
  roleVariant: Parameters<typeof ErpButton>[0]['roleVariant'];
  disabled?: boolean;
  title?: string;
  onClick: () => void;
}

export function DocumentInspectionModal({
  open,
  docNumber,
  partyName,
  status,
  icon = 'sales',
  badges = [],
  overviewCards,
  tabs,
  dockActions,
  initialTabId,
  onCopyNumber,
  onClose,
}: {
  open: boolean;
  docNumber: string;
  partyName: string;
  status: string;
  icon?: IconKey;
  badges?: readonly string[];
  overviewCards: readonly InspectorOverviewCard[];
  tabs: readonly InspectorTab[];
  dockActions: readonly InspectorDockAction[];
  initialTabId?: string;
  onCopyNumber?: () => void;
  onClose: () => void;
}) {
  const [activeTabId, setActiveTabId] = useState<string>(initialTabId || (tabs[0]?.id ?? ''));
  useEffect(() => {
    setActiveTabId(initialTabId || (tabs[0]?.id ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docNumber, open, initialTabId]);
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return (
    <ModalFrame
      open={open}
      size="workspace"
      tone="inspect"
      icon={icon}
      title={docNumber}
      subtitle={partyName}
      onClose={onClose}
      footer={
        <div className="erp-dock erp-dock-full">
          {dockActions.map((act) => (
            <ErpButton
              key={act.id}
              roleVariant={act.roleVariant}
              size="sm"
              icon={act.icon}
              disabled={act.disabled}
              title={act.title}
              onClick={act.onClick}
            >
              {act.label}
            </ErpButton>
          ))}
        </div>
      }
    >
      <div className="erp-inspector-meta-bar">
        <div className="erp-inspector-badges">
          <StatusBadge status={status} />
          {badges.map((b) => (
            <StatusBadge key={b} status={b} tone="indigo" />
          ))}
        </div>
        {onCopyNumber ? (
          <ErpButton roleVariant="secondary" size="sm" icon="duplicate" onClick={onCopyNumber}>
            Copy Reference
          </ErpButton>
        ) : null}
      </div>

      <div className="erp-overview-grid">
        {overviewCards.map((card) => (
          <div key={card.label} className={`erp-card erp-overview-card erp-overview-card-${card.tone}`}>
            <div className={`erp-overview-card-head erp-fg-${card.tone}`}>
              <ErpIcon name={card.icon} size={13} tone={card.tone} />
              <span>{card.label}</span>
            </div>
            <div className="erp-mono erp-overview-card-value">{card.value}</div>
          </div>
        ))}
      </div>

      <div className="erp-tabs" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab?.id === tab.id}
            data-active={activeTab?.id === tab.id}
            className="erp-tab-btn"
            onClick={() => setActiveTabId(tab.id)}
          >
            <ErpIcon name={tab.icon} size={13} />
            <span>{tab.label}</span>
            {tab.badge !== undefined ? <span className="erp-badge erp-tone-neutral">{tab.badge}</span> : null}
          </button>
        ))}
      </div>

      <div className="erp-inspector-tab-panel">{activeTab?.content}</div>
    </ModalFrame>
  );
}

export interface AuditDiffEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  correlationId?: string;
  changes: readonly { field: string; before: string; after: string }[];
}

export function AuditTimelineDrawer({
  open,
  title = 'Audit Trail',
  entries,
  onClose,
}: {
  open: boolean;
  title?: string;
  entries: readonly AuditDiffEntry[];
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="erp-drawer-backdrop" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className="erp-drawer">
        <header className="erp-modal-header">
          <div className="erp-drawer-title-row">
            <ErpIcon name="audit" size={17} />
            <h2 className="erp-drawer-title">{title}</h2>
          </div>
          <ErpButton roleVariant="ghost" size="sm" className="erp-modal-close" aria-label="Close audit drawer" onClick={onClose}>
            <X size={15} />
          </ErpButton>
        </header>
        <div className="erp-modal-body erp-drawer-body-stack">
          {entries.length === 0 ? (
            <p className="erp-drawer-empty">No audit entries recorded yet.</p>
          ) : (
            entries.map((entry) => (
              <div key={entry.id} className="erp-card erp-audit-card">
                <div className="erp-audit-head">
                  <StatusBadge status={entry.action} tone="indigo" />
                  <span className="erp-audit-time">{entry.timestamp}</span>
                </div>
                <div className="erp-audit-actor">
                  By {entry.actor}
                  {entry.correlationId ? <span className="erp-mono erp-audit-corr">#{entry.correlationId}</span> : null}
                </div>
                {entry.changes.map((c) => (
                  <div key={c.field} className="erp-audit-diff-row">
                    <strong>{c.field}</strong>
                    <span className="erp-fg-danger">{c.before}</span>
                    <span className="erp-fg-success">{c.after}</span>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}

/**
 * Universal 1-line "How It Works" modal matching Jasvi-Desktop ScreenGuidanceDialog.java.
 */
export function ScreenGuidanceModal({
  open,
  title,
  subtitle,
  steps,
  onClose,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  steps: readonly { heading: string; detail: string }[];
  onClose: () => void;
}) {
  return (
    <ModalFrame
      open={open}
      size="md"
      tone="notification"
      kicker="SCREEN GUIDE"
      icon="ledger"
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <ErpButton roleVariant="primary" onClick={onClose}>
          Got It
        </ErpButton>
      }
    >
      <div className="space-y-2 text-xs">
        {steps.map((s, idx) => (
          <div key={`${idx}-${s.heading}`} className="erp-card p-3">
            <strong>
              {idx + 1}. {s.heading}:
            </strong>{' '}
            <span className="erp-fg-neutral">{s.detail}</span>
          </div>
        ))}
      </div>
    </ModalFrame>
  );
}
