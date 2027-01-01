import type { ReactNode } from 'react';
import { ErpIcon } from '../erp/ErpControls';
import type { IconKey } from '../../core/ui/iconRegistry';

function PageHeader({ title, subtitle, icon, actions }: { title: string; subtitle?: string; icon?: IconKey; actions?: ReactNode }) {
  return (
    <div className="erp-tpl-header">
      <div className="erp-tpl-header-left">
        {icon ? <ErpIcon name={icon} size={22} /> : null}
        <div>
          <h1 className="erp-tpl-title">{title}</h1>
          {subtitle ? <div className="erp-tpl-subtitle">{subtitle}</div> : null}
        </div>
      </div>
      {actions ? <div className="erp-tpl-actions">{actions}</div> : null}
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
    <div className="erp-tpl-stack">
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      {kpis}
      {filters ? <div className="erp-card erp-tpl-filters">{filters}</div> : null}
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
    <div className="erp-tpl-stack">
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      <div className="erp-tpl-entry-grid">
        <div className="erp-card erp-tpl-pad">{primaryColumn}</div>
        <aside className="erp-card erp-tpl-sticky">{summaryColumn}</aside>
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
    <div className="erp-tpl-stack">
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      {toolbar ? <div className="erp-card erp-tpl-toolbar">{toolbar}</div> : null}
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
    <div className="erp-tpl-stack">
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      <div className="erp-tpl-split-grid">
        <aside className="erp-card erp-tpl-list-pane">{listPane}</aside>
        <section className="erp-card erp-tpl-pad">{editorPane}</section>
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
    <div className="erp-tpl-stack">
      <PageHeader title={title} subtitle={subtitle} icon={icon} actions={actions} />
      {kpis}
      <div className="erp-tpl-analytics-grid">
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
    <div className="erp-tpl-auth-shell">
      <div className="erp-tpl-auth-brand">
        {brandPanel}
      </div>
      <div className="erp-tpl-auth-form">
        {formPanel}
      </div>
    </div>
  );
}
