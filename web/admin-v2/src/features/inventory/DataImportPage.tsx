import { ErpButton, ErpIcon, StatusBadge } from '../../components/erp/ErpControls';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';

const IMPORT_MODULES = [
  { key: 'customers', label: 'Customers', icon: 'customer' as const },
  { key: 'suppliers', label: 'Suppliers', icon: 'supplier' as const },
  { key: 'items', label: 'Item Master', icon: 'item' as const },
  { key: 'sales', label: 'Sales Invoices', icon: 'sales' as const },
  { key: 'purchases', label: 'Purchase Bills', icon: 'purchase' as const },
  { key: 'masters', label: 'Master Lookups', icon: 'folder' as const },
  { key: 'bank_statement', label: 'Bank Statements (incl. Kotak PDF)', icon: 'bank' as const },
  { key: 'purchase_recon', label: 'Purchase Recon (GSTR-2B)', icon: 'reconcile' as const },
] as const;

export function DataImportPage() {
  return (
    <MasterCrudTemplate
      title="Data Import Templates"
      subtitle="Download official color-coded Excel templates directly from /api/master/import/template/{moduleName}"
      icon="import"
      content={
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {IMPORT_MODULES.map((m) => (
            <div key={m.key} className="erp-card p-4 flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <ErpIcon name={m.icon} size={18} />
                  <StatusBadge status="TEMPLATE" tone="teal" />
                </div>
                <div className="text-sm font-bold">{m.label}</div>
                <div className="text-xs erp-mono erp-fg-neutral">{m.key}</div>
              </div>
              <ErpButton
                roleVariant="export"
                size="sm"
                icon="excel"
                onClick={() => window.open(`/api/master/import/template/${encodeURIComponent(m.key)}`, '_blank', 'noopener')}
              >
                Download Template
              </ErpButton>
            </div>
          ))}
        </div>
      }
    />
  );
}
