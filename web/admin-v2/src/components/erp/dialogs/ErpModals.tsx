import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { ErpButton, ErpIcon, StatusBadge } from '../ErpControls';
import type { IconKey, SemanticTone } from '../../../core/ui/iconRegistry';

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | 'workspace';

export function ErpProgressBar({ percent, tone }: { percent: number; tone?: 'primary' | 'success' | 'warning' | 'danger' }) {
  const safe = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const bg =
    tone === 'success' || safe >= 100
      ? 'var(--tone-success)'
      : tone === 'danger'
        ? 'var(--tone-danger)'
        : tone === 'warning'
          ? 'var(--tone-warning)'
          : 'var(--tone-primary)';
  return (
    <div className="erp-live-progress-track">
      <div className="erp-live-progress-bar" style={{ width: `${safe}%`, background: bg }} />
    </div>
  );
}

export function ModalFrame({
  open,
  title,
  subtitle,
  icon,
  size = 'md',
  onClose,
  footer,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: IconKey;
  size?: ModalSize;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [maximized, setMaximized] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    setOffset({ x: 0, y: 0 });
    setMaximized(false);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const onHeaderPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (maximized) return;
    if ((e.target as HTMLElement | null)?.closest('button, a, input, select')) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { startX: e.clientX, startY: e.clientY, baseX: offset.x, baseY: offset.y };
  };

  const onHeaderPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    setOffset({
      x: dragRef.current.baseX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.baseY + (e.clientY - dragRef.current.startY),
    });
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
        className={`erp-modal ${sizeClass} ${maximized ? 'erp-modal-maximized' : ''}`.trim()}
        style={maximized || (offset.x === 0 && offset.y === 0) ? undefined : { transform: `translate(${offset.x}px, ${offset.y}px)` }}
      >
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
            {icon ? <ErpIcon name={icon} size={18} /> : null}
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</h2>
              {subtitle ? <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{subtitle}</div> : null}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', flexShrink: 0 }}>
            {size !== 'sm' ? (
              <ErpButton
                roleVariant="ghost"
                size="sm"
                aria-label={maximized ? 'Restore dialog size' : 'Maximize dialog'}
                onClick={() => setMaximized((m) => !m)}
              >
                {maximized ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
              </ErpButton>
            ) : null}
            <ErpButton roleVariant="ghost" size="sm" aria-label="Close modal" onClick={onClose}>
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

  return (
    <ModalFrame
      open={open}
      size="sm"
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
      <p style={{ margin: '0 0 0.6rem', fontSize: '0.88rem', fontWeight: 700, color: failed ? 'var(--tone-danger)' : 'var(--text-primary)' }}>
        {statusMessage}
      </p>
      <div className="erp-live-progress-track">
        {isIndeterminate ? (
          <div className="erp-live-progress-bar erp-live-progress-indeterminate" />
        ) : (
          <div
            className="erp-live-progress-bar"
            style={{
              width: `${Math.min(100, Math.max(0, progressPercent ?? (stage === 3 ? 100 : 0)))}%`,
              background: failed ? 'var(--tone-danger)' : stage === 3 ? 'var(--tone-success)' : 'var(--tone-primary)',
            }}
          />
        )}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem', color: 'var(--text-muted)', marginBottom: '0.75rem' }}>
        <span className="erp-mono">{mins}:{secs} elapsed</span>
        <StatusBadge status={resolvedStatus} tone={failed ? 'danger' : stage === 3 ? 'success' : 'info'} />
      </div>
      <div className="erp-live-log-box">
        {visibleLogs.map((entry, idx) => (
          <div key={`${idx}-${entry}`}>• {entry}</div>
        ))}
      </div>
      {children ? <div style={{ marginTop: '0.85rem' }}>{children}</div> : null}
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
      icon={icon}
      title={docNumber}
      subtitle={partyName}
      onClose={onClose}
      footer={
        <div className="erp-dock" style={{ width: '100%' }}>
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
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.6rem', marginBottom: '0.9rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem' }}>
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

      <div className="erp-overview-grid" style={{ marginBottom: '1rem' }}>
        {overviewCards.map((card) => (
          <div key={card.label} className="erp-card" style={{ padding: '0.7rem 0.85rem', borderLeft: `3px solid var(--tone-${card.tone})` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.72rem', fontWeight: 700 }} className={`erp-fg-${card.tone}`}>
              <ErpIcon name={card.icon} size={13} tone={card.tone} />
              <span>{card.label}</span>
            </div>
            <div className="erp-mono" style={{ fontSize: '1.05rem', fontWeight: 800, marginTop: '0.2rem', color: 'var(--text-primary)' }}>
              {card.value}
            </div>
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

      <div style={{ paddingTop: '0.9rem' }}>{activeTab?.content}</div>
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
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ErpIcon name="audit" size={17} />
            <h2 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 700 }}>{title}</h2>
          </div>
          <ErpButton roleVariant="ghost" size="sm" onClick={onClose}>
            <X size={15} />
          </ErpButton>
        </header>
        <div className="erp-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          {entries.length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>No audit entries recorded yet.</p>
          ) : (
            entries.map((entry) => (
              <div key={entry.id} className="erp-card" style={{ padding: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.3rem' }}>
                  <StatusBadge status={entry.action} tone="indigo" />
                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{entry.timestamp}</span>
                </div>
                <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>
                  By {entry.actor}
                  {entry.correlationId ? <span className="erp-mono" style={{ marginLeft: '0.5rem', color: 'var(--text-muted)' }}>#{entry.correlationId}</span> : null}
                </div>
                {entry.changes.map((c) => (
                  <div key={c.field} style={{ fontSize: '0.76rem', display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.4rem', paddingTop: '0.2rem', borderTop: '1px dashed var(--border-subtle)' }}>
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
