import { ErpButton, ErpToggleSwitch, StatusBadge } from '../../components/erp/ErpControls';
import { PERMISSION_MODULES } from '../../core/auth/permissions';

const MODULE_GROUPS: readonly { label: string; keys: readonly string[] }[] = [
  { label: 'Core & Insights', keys: ['DASHBOARD', 'REMINDERS', 'COMMUNICATION', 'REPORTS', 'DOWNLOADS'] },
  { label: 'Sales & CRM', keys: ['SALES', 'SALES_CREATE', 'SALES_RETURNS', 'QUOTATION', 'CUSTOMERS', 'CREDIT_NOTE'] },
  { label: 'Purchase & Suppliers', keys: ['PURCHASE', 'PURCHASE_CREATE', 'PURCHASE_RETURNS', 'SUPPLIERS', 'DEBIT_NOTE'] },
  { label: 'Inventory & Warehouse', keys: ['ITEM_MASTER', 'INVENTORY', 'IMPORT', 'BARCODE'] },
  { label: 'Banking & Reconciliation', keys: ['BANK_ENTRY', 'EXPENSE_ENTRY', 'BANK_STATEMENT', 'BANK_EXPENSE', 'PURCHASE_RECON', 'RECON_SUPPLIER'] },
  { label: 'Finance, GST & Tally', keys: ['GENERAL_LEDGER', 'FINANCIAL_STATEMENTS', 'AGING_ANALYSIS', 'GST_COMPLIANCE', 'EWAY_BILL', 'TALLY'] },
  { label: 'Masters & Studios', keys: ['MASTERS', 'CLIENTS_DIRECTORY', 'CLIENT_TEMPLATES', 'DOCUMENT_STUDIO', 'EXCEL_STUDIO'] },
  { label: 'Administration & Security', keys: ['USERS', 'ROLE_MANAGEMENT', 'REGISTRATION_APPROVALS', 'PERMISSION_MATRIX', 'SETTINGS', 'BACKUP', 'APPLICATION_UPDATES', 'SAFE_ROLLBACK', 'AUTOMATION', 'AUDIT', 'SYSTEM', 'MULTI_BRANCH', 'OFFLINE_SYNC', 'MOBILE_APP', 'WEB_ADMIN'] },
];

const SALES_PRESET = ['DASHBOARD', 'SALES', 'SALES_CREATE', 'SALES_RETURNS', 'QUOTATION', 'CUSTOMERS', 'CREDIT_NOTE', 'COMMUNICATION', 'REMINDERS', 'ITEM_MASTER', 'REPORTS', 'DOWNLOADS'];
const PURCHASE_PRESET = ['DASHBOARD', 'PURCHASE', 'PURCHASE_CREATE', 'PURCHASE_RETURNS', 'SUPPLIERS', 'DEBIT_NOTE', 'ITEM_MASTER', 'INVENTORY', 'BARCODE', 'PURCHASE_RECON', 'RECON_SUPPLIER', 'REPORTS', 'DOWNLOADS'];
const FINANCE_PRESET = ['DASHBOARD', 'BANK_ENTRY', 'EXPENSE_ENTRY', 'BANK_STATEMENT', 'BANK_EXPENSE', 'GENERAL_LEDGER', 'FINANCIAL_STATEMENTS', 'AGING_ANALYSIS', 'GST_COMPLIANCE', 'EWAY_BILL', 'TALLY', 'REPORTS', 'DOWNLOADS'];

function humanize(key: string): string {
  return key
    .split('_')
    .map((p) => (p.length <= 2 ? p : `${p[0]}${p.slice(1).toLowerCase()}`))
    .join(' ');
}

export function ModuleTogglePanel({
  selected,
  onChange,
  readOnly = false,
}: {
  selected: ReadonlySet<string>;
  onChange: (next: string[]) => void;
  readOnly?: boolean;
}) {
  const all = PERMISSION_MODULES as readonly string[];
  const toggleOne = (key: string, checked: boolean) => {
    if (readOnly) return;
    const next = new Set(selected);
    if (checked) next.add(key);
    else next.delete(key);
    onChange(Array.from(next));
  };

  return (
    <div className="erp-card p-3 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold">Licensed ERP Modules</span>
          <StatusBadge status={`${selected.size} / ${all.length} Active`} tone="primary" />
        </div>
        {!readOnly ? (
          <div className="flex flex-wrap gap-1.5">
            <ErpButton size="sm" roleVariant="approve" onClick={() => onChange([...all])}>All ON</ErpButton>
            <ErpButton size="sm" roleVariant="ghost" onClick={() => onChange([])}>All OFF</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" onClick={() => onChange(SALES_PRESET)}>Sales Only</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" onClick={() => onChange(PURCHASE_PRESET)}>Purchase Only</ErpButton>
            <ErpButton size="sm" roleVariant="secondary" onClick={() => onChange(FINANCE_PRESET)}>Finance Only</ErpButton>
          </div>
        ) : null}
      </div>

      <div className="max-h-72 overflow-y-auto space-y-3 pr-1">
        {MODULE_GROUPS.map((grp) => (
          <div key={grp.label} className="space-y-1.5">
            <div className="text-xs font-bold erp-fg-indigo">{grp.label}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {grp.keys.map((key) => (
                <div key={key} className="erp-card p-2">
                  <ErpToggleSwitch
                    checked={selected.has(key)}
                    disabled={readOnly}
                    onChange={(v) => toggleOne(key, v)}
                    label={humanize(key)}
                    tone="teal"
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
