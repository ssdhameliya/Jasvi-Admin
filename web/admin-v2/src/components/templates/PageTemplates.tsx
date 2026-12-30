import type { ReactNode } from 'react';
import { ErpIcon } from '../erp/ErpControls';
import type { IconKey } from '../../core/ui/iconRegistry';

function PageHeader({ title, subtitle, icon, actions }: { title: string; subtitle?: string; icon?: IconKey; actions?: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.9rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
        {icon ? <ErpIcon name={icon} size={22} /> : null}
        <div>
          <h1 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: 'var(--text-primary)' }}>{title}</h1>
          {subtitle ? <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{subtitle}</div> : null}
        </div>
      </div>
      {actions ? <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>{actions}</div> : null}
    </div>
  );
}

/** Template 1: Registers (Sales, Purchases, Returns, Notes, Audit, etc.) */
export function RegisterPageTemplate({
  title,
  subtitle,
  icon,
  actions,
  kpis,
  filters,
  table,
}: {
  title: string;
  subtitle?: string;
  icon?: IconKey;
  actions?: ReactNode;
  kpis?: ReactNode;
  filters?: ReactNode;
  table: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      {kpis}
      {filters ? <div className="erp-card" style={{ padding: '0.75rem 0.9rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>{filters}</div> : null}
      {table}
    </div>
  );
}

/** Template 2: Document Entry (2-column workspace: Sale/Purchase/Quotation/Challan) */
export function DocumentEntryTemplate({
  title,
  subtitle,
  icon,
  actions,
  primaryColumn,
  summaryColumn,
}: {
  title: string;
  subtitle?: string;
  icon?: IconKey;
  actions?: ReactNode;
  primaryColumn: ReactNode;
  summaryColumn: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(280px, 340px)', gap: '0.9rem', alignItems: 'start' }}>
        <div className="erp-card" style={{ padding: '1rem' }}>{primaryColumn}</div>
        <aside className="erp-card" style={{ padding: '1rem', position: 'sticky', top: '0.5rem' }}>{summaryColumn}</aside>
      </div>
    </div>
  );
}

/** Template 3: Master CRUD directory (Customers, Suppliers, Items, Users, Roles) */
export function MasterCrudTemplate({
  title,
  subtitle,
  icon,
  actions,
  toolbar,
  content,
}: {
  title: string;
  subtitle?: string;
  icon?: IconKey;
  actions?: ReactNode;
  toolbar?: ReactNode;
  content: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      {toolbar ? <div className="erp-card" style={{ padding: '0.75rem 0.9rem' }}>{toolbar}</div> : null}
      {content}
    </div>
  );
}

/** Template 4: Split List + Editor (Settings, Bank Recon, Master Data, Reports Hub) */
export function WorkspaceSplitTemplate({
  title,
  subtitle,
  icon,
  actions,
  listPane,
  editorPane,
}: {
  title: string;
  subtitle?: string;
  icon?: IconKey;
  actions?: ReactNode;
  listPane: ReactNode;
  editorPane: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 280px) minmax(0, 1fr)', gap: '0.9rem', alignItems: 'start' }}>
        <aside className="erp-card" style={{ padding: '0.75rem' }}>{listPane}</aside>
        <section className="erp-card" style={{ padding: '1rem' }}>{editorPane}</section>
      </div>
    </div>
  );
}

/** Template 5: Executive & 360 Analytics (Dashboard, Customer/Supplier 360, Financials) */
export function Analytics360Template({
  title,
  subtitle,
  icon,
  actions,
  kpis,
  sections,
}: {
  title: string;
  subtitle?: string;
  icon?: IconKey;
  actions?: ReactNode;
  kpis: ReactNode;
  sections: ReactNode;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      {kpis}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '0.9rem' }}>
        {sections}
      </div>
    </div>
  );
}

/** Template 6: Full-Viewport Auth Screen (edge-to-edge, zero dead white space) */
export function AuthFullScreenTemplate({
  brandPanel,
  formPanel,
}: {
  brandPanel: ReactNode;
  formPanel: ReactNode;
}) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(280px, 1.05fr) minmax(320px, 1fr)', minHeight: '420px', borderRadius: 'var(--radius-xl)', overflow: 'hidden', border: '1px solid var(--border-subtle)', boxShadow: 'var(--shadow-md)' }}>
      <div style={{ background: 'var(--bg-sidebar)', color: 'var(--text-sidebar-active)', padding: '2rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
        {brandPanel}
      </div>
      <div style={{ background: 'var(--bg-surface)', padding: '2rem', display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
        {formPanel}
      </div>
    </div>
  );
}
