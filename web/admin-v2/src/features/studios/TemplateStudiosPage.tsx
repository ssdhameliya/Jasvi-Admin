import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ErpButton, ErpInput, ErpSelect, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { SetupWizardModal } from '../auth/SetupWizardModal';

interface TemplateOptionDto {
  code: string;
  name: string;
  operationType: string;
  description?: string;
  format?: string;
}

/**
 * Unified Web catalog & binding hub for Jasvi-Desktop DocumentStudio.fxml & ExcelDesigner.fxml.
 * Option 1 architecture: live catalog browsing, operation filtering, and company template linking
 * in Admin v2; binary drag-and-drop template authoring remains on Jasvi-Desktop.
 */
export function TemplateStudiosPage({ mode }: { mode: 'DOCUMENT' | 'EXCEL' }) {
  const isExcel = mode === 'EXCEL';
  const [search, setSearch] = useState('');
  const [opFilter, setOpFilter] = useState('');
  const [wizardOpen, setWizardOpen] = useState(false);
  const { openDeepLink } = useDeepLink();

  const catalogQ = useQuery({
    queryKey: ['templates', 'catalog'],
    queryFn: async ({ signal }) => (await apiRequest<TemplateOptionDto[]>('/api/templates/catalog', { signal })).data ?? [],
  });

  const allItems = useMemo(() => {
    const raw = catalogQ.data ?? [];
    return raw.filter((t) => {
      const fmt = (t.format ?? '').toUpperCase();
      const looksExcel = fmt.includes('EXCEL') || fmt.includes('XLSX') || t.code.toUpperCase().includes('EXCEL') || t.operationType.toUpperCase().includes('EXCEL');
      return isExcel ? looksExcel : !looksExcel;
    });
  }, [catalogQ.data, isExcel]);

  const operations = useMemo(
    () => Array.from(new Set(allItems.map((i) => i.operationType).filter(Boolean))).sort(),
    [allItems]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (opFilter && item.operationType !== opFilter) return false;
      if (!q) return true;
      return `${item.code} ${item.name} ${item.operationType} ${item.description ?? ''}`.toLowerCase().includes(q);
    });
  }, [allItems, opFilter, search]);

  const kpis: KpiCardItem[] = [
    { id: 'cnt', label: isExcel ? 'Excel Templates' : 'PDF Layouts', value: String(allItems.length), icon: isExcel ? 'excel' : 'pdf', tone: isExcel ? 'success' : 'primary', sublabel: 'Live server catalog' },
    { id: 'ops', label: 'Operations', value: String(operations.length), icon: 'folder', tone: 'purple', sublabel: 'Document types covered' },
    { id: 'flt', label: 'Showing', value: String(filtered.length), icon: 'filter', tone: 'info', sublabel: 'Filtered templates' },
    { id: 'auth', label: 'Authoring Mode', value: 'Desktop', icon: 'settings', tone: 'warning', sublabel: 'Bind & inspect in Admin' },
  ];

  const columns = useMemo<ColumnDef<TemplateOptionDto & { id: string }>[]>(
    () => [
      { accessorKey: 'code', header: 'Template Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.code}</span> },
      { accessorKey: 'name', header: 'Template Name', cell: ({ row }) => <span className="font-semibold">{row.original.name}</span> },
      { accessorKey: 'operationType', header: 'Operation', cell: ({ row }) => <StatusBadge status={row.original.operationType} tone="indigo" />, meta: { align: 'center' } },
      { accessorKey: 'description', header: 'Description', cell: ({ row }) => row.original.description || '—' },
      {
        id: 'actions',
        header: 'Actions',
        cell: () => (
          <ErpButton
            size="sm"
            roleVariant="secondary"
            icon="link"
            onClick={() => openDeepLink({ moduleKey: 'SUPERADMIN', reference: '', source: isExcel ? 'Excel Studio' : 'Document Studio' })}
          >
            Bind to Client
          </ErpButton>
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isExcel]
  );

  return (
    <>
      <RegisterPageTemplate
        title={isExcel ? 'Excel Studio Catalog' : 'Document Studio Catalog'}
        subtitle={
          isExcel
            ? 'Browse registered Excel workbook templates and link them per company profile'
            : 'Browse official GST PDF layouts and link them per company profile'
        }
        icon={isExcel ? 'excel' : 'pdf'}
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => setWizardOpen(true)}>
              Setup Wizard
            </ErpButton>
            <ErpButton
              size="sm"
              roleVariant="secondary"
              icon="settings"
              onClick={() => openDeepLink({ moduleKey: 'SETTINGS', reference: '', source: isExcel ? 'Excel Studio' : 'Document Studio' })}
            >
              Email / WA Templates
            </ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void catalogQ.refetch()}>
              Refresh
            </ErpButton>
          </div>
        }
        kpis={<KpiCardRow items={kpis} />}
        filters={
          <div className="space-y-2">
            <div className="erp-card p-2.5 text-xs erp-fg-primary">
              <strong>Catalog &amp; Binding Mode:</strong> Drag-and-drop binary template authoring (<code>{isExcel ? 'ExcelDesigner.fxml' : 'DocumentStudio.fxml'}</code>) runs on <strong>Jasvi-Desktop</strong>. Use Admin v2 to inspect available templates, bind them to client companies, and manage Email/WhatsApp message templates.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <ErpInput placeholder="Search template code, name, description..." value={search} onChange={(e) => setSearch(e.target.value)} />
              <ErpSelect value={opFilter} onChange={(e) => setOpFilter(e.target.value)}>
                <option value="">All Operations</option>
                {operations.map((op) => <option key={op} value={op}>{op}</option>)}
              </ErpSelect>
              <ErpButton size="sm" roleVariant="ghost" icon="cancel" onClick={() => { setSearch(''); setOpFilter(''); }}>
                Reset
              </ErpButton>
            </div>
          </div>
        }
        table={
          <ErpDataTable
            data={filtered.map((t) => ({ ...t, id: t.code }))}
            columns={columns}
            isLoading={catalogQ.isLoading}
            hideCsvButton
            emptyMessage={
              isExcel
                ? 'No Excel-specific templates are registered yet in /api/templates/catalog. Author and publish custom .xlsx layouts from Jasvi-Desktop Excel Studio.'
                : 'No PDF templates found in /api/templates/catalog.'
            }
          />
        }
      />
      <SetupWizardModal open={wizardOpen} onClose={() => setWizardOpen(false)} />
    </>
  );
}
