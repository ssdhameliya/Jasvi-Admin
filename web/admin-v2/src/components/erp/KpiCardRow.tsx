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
        return (
          <article
            key={item.id}
            className="erp-kpi-card"
            role={item.onClick ? 'button' : undefined}
            tabIndex={item.onClick ? 0 : undefined}
            onClick={item.onClick}
            onKeyDown={item.onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); item.onClick?.(); } } : undefined}
            style={{
              borderLeftColor: `var(--tone-${item.tone})`,
              cursor: item.onClick ? 'pointer' : undefined,
              outline: item.active ? `2px solid var(--tone-${item.tone})` : undefined,
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem' }}>
                <div className={`erp-fg-${item.tone}`} style={{ fontSize: '0.75rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {item.label}
                </div>
                {item.pill ? <span className={`erp-badge erp-tone-${pTone}`}>{item.pill}</span> : null}
              </div>
              <div className={`erp-fg-${item.tone} erp-mono`} style={{ fontSize: '1.35rem', fontWeight: 800, marginTop: '0.2rem' }}>
                {item.value}
              </div>
              {item.sublabel ? (
                <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '0.15rem' }}>{item.sublabel}</div>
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
