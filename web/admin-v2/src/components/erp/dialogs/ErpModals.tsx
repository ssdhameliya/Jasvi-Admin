import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { ErpButton, ErpIcon, StatusBadge } from '../ErpControls';
import type { IconKey, SemanticTone } from '../../../core/ui/iconRegistry';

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
  size?: 'md' | 'lg' | 'xl';
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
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
  const sizeClass = size === 'xl' ? 'erp-modal-xl' : size === 'lg' ? 'erp-modal-lg' : '';
  return (
    <div className="erp-modal-backdrop" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`erp-modal ${sizeClass}`.trim()}>
        <header className="erp-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', minWidth: 0 }}>
            {icon ? <ErpIcon name={icon} size={18} /> : null}
            <div style={{ minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>{title}</h2>
              {subtitle ? <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{subtitle}</div> : null}
            </div>
          </div>
          <ErpButton roleVariant="ghost" size="sm" aria-label="Close modal" onClick={onClose}>
            <X size={15} />
          </ErpButton>
        </header>
        <div className="erp-modal-body">{children}</div>
        {footer ? <footer className="erp-modal-footer">{footer}</footer> : null}
      </div>
    </div>
  );
}

export function LiveOperationModal({
  open,
  title,
  stage,
  stageLabels = ['1. Prepare', '2. Transmit / Process', '3. Result Summary'],
  statusMessage,
  progressPercent,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  stage: 1 | 2 | 3;
  stageLabels?: readonly [string, string, string];
  statusMessage: string;
  progressPercent?: number;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <ModalFrame
      open={open}
      title={title}
      icon="activity"
      onClose={onClose}
      footer={
        <ErpButton roleVariant={stage === 3 ? 'save' : 'secondary'} onClick={onClose}>
          {stage === 3 ? 'Done' : 'Close'}
        </ErpButton>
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
      <p style={{ margin: '0 0 0.75rem', fontSize: '0.86rem', color: 'var(--text-primary)' }}>{statusMessage}</p>
      {progressPercent !== undefined ? (
        <div style={{ height: '0.5rem', borderRadius: '9999px', background: 'var(--bg-surface-muted)', overflow: 'hidden', border: '1px solid var(--border-subtle)', marginBottom: '0.9rem' }}>
          <div style={{ height: '100%', width: `${Math.min(100, Math.max(0, progressPercent))}%`, background: 'var(--tone-primary)', transition: 'width 0.25s ease' }} />
        </div>
      ) : null}
      {children}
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
  onClick: () => void;
}

export function DocumentInspectionModal({
  open,
  docNumber,
  partyName,
  status,
  badges = [],
  overviewCards,
  tabs,
  dockActions,
  onCopyNumber,
  onClose,
}: {
  open: boolean;
  docNumber: string;
  partyName: string;
  status: string;
  badges?: readonly string[];
  overviewCards: readonly InspectorOverviewCard[];
  tabs: readonly InspectorTab[];
  dockActions: readonly InspectorDockAction[];
  onCopyNumber?: () => void;
  onClose: () => void;
}) {
  const [activeTabId, setActiveTabId] = useState<string>(tabs[0]?.id ?? '');
  useEffect(() => {
    setActiveTabId(tabs[0]?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docNumber]);
  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];

  return (
    <ModalFrame
      open={open}
      size="xl"
      icon="sales"
      title={docNumber}
      subtitle={partyName}
      onClose={onClose}
      footer={
        <div className="erp-dock" style={{ width: '100%' }}>
          {dockActions.map((act) => (
            <ErpButton key={act.id} roleVariant={act.roleVariant} size="sm" icon={act.icon} onClick={act.onClick}>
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
