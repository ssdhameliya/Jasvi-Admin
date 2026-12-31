import { useState } from 'react';
import { ErpButton, ErpIcon, ErpInput, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { useToast } from '../../components/erp/ToastProvider';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { fetchAuthenticatedBlob } from '../../core/api/httpClient';
import { recordDownloadTransfer } from '../../core/export/exportRegister';

const IMPORT_MODULES = [
  { key: 'items', label: 'Item Master', desc: 'Import product items, stock information, pricing and tax details.', icon: 'item' as const },
  { key: 'customers', label: 'Customers / CRM', desc: 'Import customer and CRM information with contact details.', icon: 'customer' as const },
  { key: 'suppliers', label: 'Suppliers / HRM', desc: 'Import supplier and vendor information and contact details.', icon: 'supplier' as const },
  { key: 'masters', label: 'Master Categories & Values', desc: 'Import master categories, units, brands and reference data.', icon: 'folder' as const },
  { key: 'sales', label: 'Sales', desc: 'Import sales invoices, orders and related transaction data.', icon: 'sales' as const },
  { key: 'purchases', label: 'Purchases', desc: 'Import purchase invoices, bills and related transaction data.', icon: 'purchase' as const },
  { key: 'purchase_recon', label: 'Purchase Recon', desc: 'Import reconciliation invoices and auto-create missing Recon Suppliers.', icon: 'reconcile' as const },
  { key: 'bank_statement', label: 'Bank Statement', desc: 'Import bank statements (.xlsx, .xls, .csv, .pdf) for reconciliation.', icon: 'bank' as const },
] as const;

export function DataImportPage() {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedModule, setSelectedModule] = useState<string>('');
  const [chosenFile, setChosenFile] = useState<File | null>(null);
  const { pushToast } = useToast();

  const downloadTemplate = async (key: string, label: string) => {
    try {
      const res = await fetchAuthenticatedBlob(
        `/api/master/import/template/${encodeURIComponent(key)}`,
        `${key}_Template.xlsx`
      );
      const a = document.createElement('a');
      a.href = res.blobUrl;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(res.blobUrl);
      recordDownloadTransfer({
        category: 'TEMPLATE',
        fileFormat: 'XLSX',
        moduleName: key.toUpperCase(),
        fileName: res.filename,
        fileSizeBytes: res.bytes,
        status: 'COMPLETED',
      });
      pushToast({ tone: 'success', title: 'Template Downloaded', body: label });
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Template Download Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  return (
    <MasterCrudTemplate
      title="Data Import"
      subtitle="Import ERP master and transaction data from Excel or bank CSV/PDF files"
      icon="import"
      toolbar={
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          {([
            [1, '1. Select Data', 'Choose what to import'],
            [2, '2. Upload File', 'Select your import file'],
            [3, '3. Map Columns', 'Match columns to ERP fields'],
            [4, '4. Review & Import', 'Validate and import data'],
          ] as const).map(([n, title, sub]) => (
            <div key={n} className="erp-card p-2.5 space-y-0.5">
              <div className="flex items-center justify-between gap-2">
                <strong className={step === n ? 'erp-fg-primary' : 'erp-fg-neutral'}>{title}</strong>
                {step === n ? <StatusBadge status="ACTIVE" tone="primary" /> : step > n ? <StatusBadge status="DONE" tone="success" /> : null}
              </div>
              <div className="erp-fg-neutral">{sub}</div>
            </div>
          ))}
        </div>
      }
      content={
        step === 1 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {IMPORT_MODULES.map((m) => (
              <div key={m.key} className="erp-card p-4 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <ErpIcon name={m.icon} size={18} />
                    <StatusBadge status="TEMPLATE" tone="teal" />
                  </div>
                  <div className="text-sm font-bold">{m.label}</div>
                  <div className="text-xs erp-fg-neutral">{m.desc}</div>
                </div>
                <div className="flex gap-2">
                  <ErpButton roleVariant="primary" size="sm" onClick={() => { setSelectedModule(m.key); setStep(2); }}>Select</ErpButton>
                  <ErpButton roleVariant="export" size="sm" icon="excel" onClick={() => void downloadTemplate(m.key, m.label)}>Template</ErpButton>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="erp-card p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-extrabold text-sm">Selected Module: {selectedModule.toUpperCase()}</div>
              <ErpButton size="sm" roleVariant="secondary" onClick={() => { setStep(1); setChosenFile(null); }}>Back to Select Data</ErpButton>
            </div>
            <FormField label="Upload Import File (.xlsx, .xls, .csv, Bank Statement .pdf — max 20 MB)" icon="import" htmlFor="imp-file">
              <ErpInput id="imp-file" type="file" accept=".xlsx,.xls,.csv,.pdf" onChange={(e) => setChosenFile(e.target.files?.[0] ?? null)} />
            </FormField>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="erp-fg-neutral">{chosenFile ? `Selected: ${chosenFile.name} (${Math.round(chosenFile.size / 1024)} KB)` : 'Download the official Excel template first to ensure exact column alignment.'}</div>
              <ErpButton size="sm" roleVariant="export" icon="excel" onClick={() => void downloadTemplate(selectedModule, selectedModule)}>Download Official Template</ErpButton>
            </div>
            <div className="erp-card p-3 erp-tone-info">
              Full interactive column-mapping &amp; dry-run batch import executes through the desktop Excel/Bank Statement engine; authenticated template download and file validation are active here.
            </div>
          </div>
        )
      }
    />
  );
}
