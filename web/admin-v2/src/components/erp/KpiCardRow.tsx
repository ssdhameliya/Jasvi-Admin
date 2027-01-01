import { getIconEntry, type IconKey, type SemanticTone } from '../../core/ui/iconRegistry';

export interface KpiCardItem {
  id: string;
  label: string;
  value: string;
  icon: IconKey;
  tone: SemanticTone;
  sublabel?: string;
  pill?: string;
  pillTone?: SemanticTone;
  onClick?: () => void;
  active?: boolean;
}

export function KpiCardRow({ items }: { items: readonly KpiCardItem[] }) {
  return (
    <section className="erp-kpi-grid" aria-label="Key Performance Indicators">
      {items.map((item) => {
        const Icon = getIconEntry(item.icon).icon;
        const pTone = item.pillTone ?? item.tone;
        const cardClasses = [
          'erp-kpi-card',
          `erp-kpi-accent-${item.tone}`,
          item.onClick ? 'erp-kpi-card-clickable' : '',
          item.active ? 'erp-kpi-card-active' : '',
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <article
            key={item.id}
            className={cardClasses}
            role={item.onClick ? 'button' : undefined}
            tabIndex={item.onClick ? 0 : undefined}
            onClick={item.onClick}
            onKeyDown={item.onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.onClick?.(); } } : undefined}
          >
            <div className="erp-kpi-body">
              <div className="erp-kpi-head">
                <div className={`erp-fg-${item.tone} erp-kpi-label`}>
                  {item.label}
                </div>
                {item.pill ? <span className={`erp-badge erp-tone-${pTone}`}>{item.pill}</span> : null}
              </div>
              <div className={`erp-fg-${item.tone} erp-mono erp-kpi-value`}>
                {item.value}
              </div>
              {item.sublabel ? (
                <div className="erp-kpi-sublabel">{item.sublabel}</div>
              ) : null}
            </div>
            <div className={`erp-kpi-icon erp-tone-${item.tone}`}>
              <Icon size={18} aria-hidden="true" />
            </div>
          </article>
        );
      })}
    </section>
  );
}
