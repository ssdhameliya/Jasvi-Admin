import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import type { MasterCategoryDto, MasterLookupDto } from '../../core/api/governanceTypes';
import { useAuth } from '../../core/auth/permissions';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { useSettings } from '../../core/settings/settingsStore';
import type { IconKey } from '../../core/ui/iconRegistry';

type LookupModalMode = 'CREATE' | 'EDIT' | 'VIEW';

function isRoleCategory(name: string): boolean {
  return name.trim().toUpperCase() === 'ROLE';
}

function isSuperAdminAccessCategory(name: string): boolean {
  const up = name.trim().toUpperCase();
  return up === 'SUPER ADMIN ACCESS' || up === 'SUPERADMIN_ACCESS';
}

function categoryIcon(name: string): IconKey {
  const n = name.trim().toUpperCase();
  if (n.includes('BANK')) return 'bank';
  if (n.includes('GST') || n.includes('TAX')) return 'tax';
  if (n.includes('PAYMENT')) return 'payment';
  if (n.includes('UNIT') || n.includes('INVENT')) return 'inventory';
  if (n.includes('ROLE')) return 'userCheck';
  if (n.includes('SUPER') || n.includes('SECURITY')) return 'security';
  if (n.includes('CURRENCY')) return 'amount';
  if (n.includes('EMAIL')) return 'email';
  if (n.includes('WHATSAPP')) return 'whatsapp';
  if (n.includes('REFERENCE')) return 'sales';
  return 'folder';
}

function categorySubSectionKey(name: string): string | null {
  const n = name.trim().toUpperCase();
  if (n === 'CATEGORY') return 'MASTERS.CATEGORIES';
  if (n === 'UNIT') return 'MASTERS.UNITS';
  if (n === 'MATERIAL') return 'MASTERS.MATERIALS';
  if (n === 'BRAND') return 'MASTERS.BRANDS';
  if (n === 'GST') return 'MASTERS.GST';
  if (n === 'DISCOUNT') return 'MASTERS.DISCOUNT';
  if (n === 'PAYMENT_MODE') return 'MASTERS.PAYMENT_MODES';
  if (n === 'ROLE') return 'MASTERS.ROLES';
  return null;
}

export function MasterDataPage() {
  const [selectedCategory, setSelectedCategory] = useState('');
  const [categorySearch, setCategorySearch] = useState('');
  const [valueSearch, setValueSearch] = useState('');
  const [selectedLookup, setSelectedLookup] = useState<MasterLookupDto | null>(null);
  const [page, setPage] = useState(1);
  const [modalMode, setModalMode] = useState<LookupModalMode | null>(null);
  const [modalItem, setModalItem] = useState<Partial<MasterLookupDto> | null>(null);
  const [errValue, setErrValue] = useState<string | null>(null);
  const [toggleConfirm, setToggleConfirm] = useState<MasterLookupDto | null>(null);
  const [ownerInfoOpen, setOwnerInfoOpen] = useState(false);

  const { pushToast } = useToast();
  const { isAdmin, hasPermission } = useAuth();
  const qc = useQueryClient();
  const { state: settings } = useSettings();
  const { pending, consumeForView } = useDeepLink();

  useEffect(() => {
    const dl = consumeForView('masters');
    if (!dl?.reference) return;
    setValueSearch(dl.reference);
    setPage(1);
  }, [pending, consumeForView]);

  const canCreate = isAdmin || hasPermission('MASTERS.CREATE_LOOKUP');
  const canEdit = isAdmin || hasPermission('MASTERS.EDIT_LOOKUP');
  const canDelete = isAdmin || hasPermission('MASTERS.DELETE_LOOKUP');
  const canExport = isAdmin || hasPermission('MASTERS.EXPORT');

  const categoriesQuery = useQuery({
    queryKey: ['master', 'categories'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<MasterCategoryDto[]>('/api/master/categories', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const categories = useMemo(() => {
    const raw = categoriesQuery.data ?? [];
    if (isAdmin) return raw;
    return raw.filter((c) => {
      const sub = categorySubSectionKey(c.categoryName);
      return sub ? hasPermission(sub) : hasPermission('MASTERS.VIEW');
    });
  }, [categoriesQuery.data, isAdmin, hasPermission]);

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => (c.categoryName ?? '').toLowerCase().includes(q));
  }, [categories, categorySearch]);

  const activeCategoryObj = useMemo(() => {
    if (selectedCategory) {
      return categories.find((c) => c.categoryName === selectedCategory || c.categoryCode === selectedCategory) ?? null;
    }
    return categories[0] ?? null;
  }, [categories, selectedCategory]);

  const activeCategoryName = activeCategoryObj?.categoryName ?? '';
  const roleMode = isRoleCategory(activeCategoryName);
  const ownerMode = isSuperAdminAccessCategory(activeCategoryName);

  // Desktop 1:1 endpoint: returns ALL active + inactive LookupDto[] rows
  const lookupsQuery = useQuery({
    queryKey: ['master', 'lookups', 'all', activeCategoryName],
    enabled: Boolean(activeCategoryName),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<MasterLookupDto[]>(
        `/api/master/lookups?type=${encodeURIComponent(activeCategoryName)}`,
        { signal }
      );
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const allLookups = useMemo(() => lookupsQuery.data ?? [], [lookupsQuery.data]);
  const filteredLookups = useMemo(() => {
    const q = valueSearch.trim().toLowerCase();
    if (!q) return allLookups;
    return allLookups.filter((r) => `${r.lookupCode} ${r.lookupValue} ${r.description ?? ''}`.toLowerCase().includes(q));
  }, [allLookups, valueSearch]);

  const pageSize = 10;
  const pagedLookups = useMemo(() => {
    const start = (Math.max(1, page) - 1) * pageSize;
    return filteredLookups.slice(start, start + pageSize).map((r, i) => ({ ...r, id: r.id ?? start + i }));
  }, [filteredLookups, page]);

  // Modal keyboard shortcuts: Ctrl+S / F10 Save, Esc Cancel
  useEffect(() => {
    if (!modalMode || !modalItem) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey && e.key.toLowerCase() === 's') || e.key === 'F10') {
        if (modalMode !== 'VIEW') {
          e.preventDefault();
          const val = (modalItem.lookupValue ?? '').trim();
          if (!val) {
            setErrValue('Value is required.');
            return;
          }
          setErrValue(null);
          saveLookupMut.mutate(modalItem);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalMode, modalItem]);

  const openCreateModal = async () => {
    if (!activeCategoryName || !canCreate) return;
    setErrValue(null);
    let nextCode = '';
    if (!roleMode) {
      try {
        const res = await apiRequest<{ code?: string }>(`/api/master/lookups/next-code?type=${encodeURIComponent(activeCategoryName)}`);
        nextCode = res.data?.code ?? '';
      } catch {
        nextCode = '';
      }
    }
    setModalMode('CREATE');
    setModalItem({
      lookupType: activeCategoryName,
      lookupCode: nextCode,
      lookupValue: '',
      description: '',
      displayOrder: 1,
      active: true,
      rowVersion: 0,
    });
  };

  const saveLookupMut = useMutation({
    mutationFn: async (item: Partial<MasterLookupDto>) => {
      const isEdit = modalMode === 'EDIT' && item.id !== undefined;
      return apiRequest<MasterLookupDto>('/api/master/lookups', {
        method: isEdit ? 'PUT' : 'POST',
        body: {
          id: isEdit ? item.id : undefined,
          lookupType: item.lookupType || activeCategoryName,
          lookupCode: isEdit ? (item.lookupCode ?? '').trim() : '',
          lookupValue: (item.lookupValue ?? '').trim(),
          description: (item.description ?? '').trim(),
          displayOrder: Math.max(1, Math.min(999, Number(item.displayOrder ?? 1) || 1)),
          active: item.active !== false,
          rowVersion: isEdit ? Number(item.rowVersion ?? 0) : 0,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Sent for Approval' : modalMode === 'EDIT' ? 'Master Value Updated' : 'Master Value Created',
        body: res.staged?.userMessage,
      });
      if (valueSearch.trim() && res.data?.lookupValue && !res.data.lookupValue.toLowerCase().includes(valueSearch.trim().toLowerCase())) {
        setValueSearch('');
      }
      if (res.data) setSelectedLookup(res.data);
      setModalMode(null);
      setModalItem(null);
      setErrValue(null);
      void qc.invalidateQueries({ queryKey: ['master'] });
      void qc.invalidateQueries({ queryKey: ['lookup'] });
      void qc.invalidateQueries({ queryKey: ['reference-formats'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const toggleActiveMut = useMutation({
    mutationFn: async (item: MasterLookupDto) => {
      if (item.id === undefined) throw new Error('Missing lookup ID');
      const nextActive = item.active === false;
      const rv = Number(item.rowVersion ?? 0);
      if (!nextActive) {
        return apiRequest(`/api/master/lookups/${encodeURIComponent(String(item.id))}?rowVersion=${rv}`, { method: 'DELETE' });
      }
      return apiRequest(
        `/api/master/lookups/${encodeURIComponent(String(item.id))}/active?active=true&rowVersion=${rv}`,
        { method: 'PUT' }
      );
    },
    onSuccess: (res, item) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Sent for Approval' : item.active === false ? 'Lookup Reactivated' : 'Lookup Deactivated',
        body: res.staged?.userMessage,
      });
      setToggleConfirm(null);
      void qc.invalidateQueries({ queryKey: ['master'] });
      void qc.invalidateQueries({ queryKey: ['lookup'] });
      void qc.invalidateQueries({ queryKey: ['reference-formats'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Status Change Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const exportCsv = () => {
    const codeHeader = roleMode ? 'Role Code' : 'Code';
    const valHeader = roleMode ? 'Role Name' : ownerMode ? 'Company Name' : 'Value';
    const descHeader = ownerMode ? 'Machine ID' : 'Description';
    triggerCsvDownload(
      `${activeCategoryName.replace(/[^A-Za-z0-9_-]+/g, '_')}.csv`,
      [codeHeader, valHeader, descHeader],
      filteredLookups.map((r) => [
        roleMode ? r.lookupValue.toUpperCase() : r.lookupCode,
        r.lookupValue,
        r.description ?? '',
      ])
    );
  };

  const exportExcel = () => {
    const codeHeader = roleMode ? 'Role Code' : 'Code';
    const valHeader = roleMode ? 'Role Name' : ownerMode ? 'Company Name' : 'Value';
    const descHeader = ownerMode ? 'Machine ID' : 'Description';
    triggerXlsxDownload(
      `${activeCategoryName.replace(/[^A-Za-z0-9_-]+/g, '_')}.xlsx`,
      activeCategoryName || 'Master Data',
      [codeHeader, valHeader, descHeader],
      filteredLookups.map((r) => [
        roleMode ? r.lookupValue.toUpperCase() : r.lookupCode,
        r.lookupValue,
        r.description ?? '',
      ])
    );
  };

  const exportPdf = () =>
    openPrintableRegisterPdf({
      title: `Master Data — ${activeCategoryName}`,
      companyName: settings.companyName,
      subtitle: `${filteredLookups.length} lookup value(s)`,
      headers: [roleMode ? 'Role Code' : 'Code', roleMode ? 'Role Name' : ownerMode ? 'Company Name' : 'Value', ownerMode ? 'Machine ID' : 'Description', 'Status'],
      rows: filteredLookups.map((r) => [
        roleMode ? r.lookupValue.toUpperCase() : r.lookupCode,
        r.lookupValue,
        r.description ?? '',
        r.active === false ? 'Inactive' : 'Active',
      ]),
      moduleName: 'MASTER_DATA',
    });

  const columns = useMemo<ColumnDef<MasterLookupDto & { id: number }>[]>(
    () => [
      {
        accessorKey: 'lookupCode',
        header: roleMode ? 'Role Code' : 'Code',
        cell: ({ row }) => (
          <span className="erp-mono erp-fg-primary font-bold">
            {roleMode ? row.original.lookupValue.toUpperCase() : row.original.lookupCode}
          </span>
        ),
      },
      {
        accessorKey: 'lookupValue',
        header: roleMode ? 'Role Name' : ownerMode ? 'Company Name' : 'Value',
        cell: ({ row }) => <span className="font-semibold">{row.original.lookupValue}</span>,
      },
      {
        accessorKey: 'description',
        header: ownerMode ? 'Machine ID' : 'Description',
        cell: ({ row }) => <span className="erp-fg-neutral">{row.original.description || ''}</span>,
      },
      {
        accessorKey: 'active',
        header: 'Status',
        cell: ({ row }) => (
          <StatusBadge
            status={row.original.active === false ? 'Inactive' : 'Active'}
            tone={row.original.active === false ? 'danger' : 'success'}
          />
        ),
        meta: { align: 'center' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: 'view', label: 'View Details', icon: 'view', onSelect: () => { setErrValue(null); setModalMode('VIEW'); setModalItem(row.original); } },
              { id: 'edit', label: 'Edit Lookup', icon: 'edit', disabled: !canEdit, onSelect: () => { setErrValue(null); setModalMode('EDIT'); setModalItem(row.original); } },
              {
                id: 'toggle',
                label: row.original.active === false ? 'Reactivate Lookup' : 'Deactivate Lookup',
                icon: row.original.active === false ? 'approve' : 'cancel',
                disabled: !canDelete,
                onSelect: () => setToggleConfirm(row.original),
              },
              { id: 'ref', label: 'Refresh', icon: 'refresh', dividerBefore: true, onSelect: () => void qc.invalidateQueries({ queryKey: ['master'] }) },
            ]}
          />
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roleMode, ownerMode, canEdit, canDelete]
  );

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!modalItem || modalMode === 'VIEW') return;
    if (!modalItem.lookupValue?.trim()) {
      setErrValue('Value is required.');
      return;
    }
    setErrValue(null);
    saveLookupMut.mutate(modalItem);
  };

  const errMsg =
    categoriesQuery.error instanceof Error
      ? categoriesQuery.error.message
      : lookupsQuery.error instanceof Error
        ? lookupsQuery.error.message
        : null;

  return (
    <>
      <WorkspaceSplitTemplate
        title="Master Data Management"
        subtitle="Manage lookup categories and master records"
        icon="folder"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['master'] })}>
              Refresh
            </ErpButton>
          </div>
        }
        listPane={
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-bold erp-fg-neutral uppercase px-1">
              <ErpIcon name="layers" size={14} tone="primary" />
              <span>Lookup Categories</span>
            </div>
            <ErpInput
              placeholder="Search Categories..."
              value={categorySearch}
              onChange={(e) => setCategorySearch(e.target.value)}
            />
            <div className="space-y-1 max-h-[65vh] overflow-y-auto">
              {filteredCategories.map((cat) => {
                const active = activeCategoryName === cat.categoryName;
                return (
                  <ErpButton
                    key={cat.categoryCode || cat.id}
                    roleVariant={active ? 'primary' : 'ghost'}
                    size="sm"
                    icon={categoryIcon(cat.categoryName)}
                    className="w-full justify-start"
                    onClick={() => { setSelectedCategory(cat.categoryName); setSelectedLookup(null); setPage(1); }}
                  >
                    <div className="flex items-center justify-between gap-2 text-left w-full min-w-0">
                      <div className="flex flex-col min-w-0">
                        <span className="truncate font-bold">{cat.categoryName}</span>
                        <span className="text-[10px] opacity-80">
                          {cat.activeValueCount ?? 0} active out of {cat.valueCount ?? 0}
                        </span>
                      </div>
                      <StatusBadge status={cat.active === false ? 'INACTIVE' : 'ACTIVE'} tone={cat.active === false ? 'danger' : 'success'} />
                    </div>
                  </ErpButton>
                );
              })}
            </div>
          </div>
        }
        editorPane={
          <div className="space-y-4">
            {errMsg ? (
              <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">Error loading master data: {errMsg}</div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-60">
                <ErpInput
                  placeholder="Search lookup values..."
                  value={valueSearch}
                  onChange={(e) => { setValueSearch(e.target.value); setPage(1); }}
                />
              </div>
              <ErpButton roleVariant="create" size="sm" icon="create" disabled={!activeCategoryName || !canCreate} onClick={() => void openCreateModal()}>
                Add Lookup
              </ErpButton>
              <ExportMenu disabled={!activeCategoryName || !canExport} onExportExcel={exportExcel} onExportCsv={exportCsv} onExportPdf={exportPdf} />
            </div>

            <KpiCardRow
              items={[
                { id: 'cats', label: 'Categories', value: String(categories.length), icon: 'folder', tone: 'primary', pill: 'Groups', pillTone: 'info', sublabel: 'Total Categories' },
                { id: 'vals', label: 'Lookup Values', value: String(filteredLookups.length), icon: 'tag', tone: 'success', pill: 'Active', pillTone: 'success', sublabel: 'Total Values' },
                {
                  id: 'sel',
                  label: 'Selected',
                  value: activeCategoryObj ? `${activeCategoryName} • ${activeCategoryObj.active === false ? 'INACTIVE' : 'ACTIVE'}` : '-',
                  icon: activeCategoryName ? categoryIcon(activeCategoryName) : 'layers',
                  tone: 'purple',
                  pill: 'Current',
                  pillTone: 'neutral',
                  sublabel: 'Category Status',
                },
                { id: 'sys', label: 'System Status', value: 'READY', icon: 'approve', tone: 'orange', pill: 'Online', pillTone: 'success', sublabel: 'Database Connected' },
              ]}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <ErpIcon name={activeCategoryName ? categoryIcon(activeCategoryName) : 'folder'} size={16} tone="indigo" />
                <span>Lookup Values</span>
                {ownerMode ? (
                  <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setOwnerInfoOpen(true)}>
                    How SUPER ADMIN ACCESS works
                  </ErpButton>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <ErpButton roleVariant="create" size="sm" icon="create" disabled={!activeCategoryName || !canCreate} onClick={() => void openCreateModal()}>Add</ErpButton>
                <ErpButton roleVariant="secondary" size="sm" icon="edit" disabled={!selectedLookup || !canEdit} onClick={() => { if (selectedLookup) { setErrValue(null); setModalMode('EDIT'); setModalItem(selectedLookup); } }}>Edit</ErpButton>
                <ErpButton roleVariant="delete" size="sm" icon={selectedLookup?.active === false ? 'approve' : 'cancel'} disabled={!selectedLookup || !canDelete} onClick={() => { if (selectedLookup) setToggleConfirm(selectedLookup); }}>
                  {selectedLookup?.active === false ? 'Reactivate' : 'Deactivate'}
                </ErpButton>
                <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['master'] })}>Refresh</ErpButton>
              </div>
            </div>

            <div className="text-xs font-bold erp-fg-neutral uppercase">Master Records</div>
            <ErpDataTable
              data={pagedLookups}
              columns={columns}
              isLoading={lookupsQuery.isLoading}
              highlightedRowId={selectedLookup?.id ?? null}
              onRowClick={(r) => setSelectedLookup(r)}
              page={page}
              pageSize={pageSize}
              totalRows={filteredLookups.length}
              onPageChange={setPage}
              hideCsvButton
              onExportCsv={exportCsv}
              unitLabel="records"
              emptyMessage="No Records Found. Create a lookup value using the Add button."
            />
          </div>
        }
      />

      <ModalFrame
        open={Boolean(modalItem && modalMode)}
        title={
          modalMode === 'VIEW'
            ? `View ${roleMode ? 'Role' : activeCategoryName} Details`
            : modalMode === 'EDIT'
              ? `Edit ${roleMode ? 'Role' : activeCategoryName} Value`
              : `Add ${roleMode ? 'Role' : activeCategoryName} Value`
        }
        subtitle={
          modalMode === 'VIEW'
            ? 'Master lookup value specification and display order configuration'
            : roleMode
              ? 'Define role name; Role Code is derived automatically.'
              : ownerMode
                ? 'Map an authorized Company Name to its Machine ID.'
                : `Category: ${activeCategoryName}`
        }
        icon="folder"
        onClose={() => { setModalMode(null); setModalItem(null); setErrValue(null); }}
      >
        <form className="space-y-3 text-xs" onSubmit={handleSave}>
          <div className="flex items-center justify-between">
            <StatusBadge
              status={
                modalMode === 'CREATE'
                  ? `NEW ${activeCategoryName.toUpperCase()} DRAFT`
                  : `${modalMode} ${activeCategoryName.toUpperCase()} (${modalItem?.lookupCode ?? ''})`
              }
              tone={modalMode === 'CREATE' ? 'primary' : modalMode === 'EDIT' ? 'warning' : 'info'}
            />
            <span className="erp-field-hint">
              {modalMode === 'VIEW' ? 'Shortcuts: [Esc] Close' : 'Shortcuts: [Ctrl+S] / [F10] Save • [Esc] Cancel'}
            </span>
          </div>

          <div className="erp-settings-subcard space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold">1. MASTER VALUE &amp; SYSTEM IDENTIFIER</span>
              <StatusBadge status="Master Definition" tone="info" />
            </div>
            <FormField
              label={roleMode ? 'Role Code' : 'Master Code *'}
              icon="tag"
              htmlFor="lk-code"
              hint={roleMode ? 'Derived from Role Name; the internal master ID is hidden.' : 'System-generated master identifier'}
            >
              <ErpInput
                id="lk-code"
                value={roleMode ? (modalItem?.lookupValue ?? '').toUpperCase() : (modalItem?.lookupCode ?? '')}
                readOnly
                placeholder="Auto generated"
              />
            </FormField>
            <FormField
              label={roleMode ? 'Role Name' : ownerMode ? 'Company Name' : 'Display Value'}
              icon="edit"
              required
              htmlFor="lk-val"
              error={errValue ?? undefined}
            >
              <ErpInput
                id="lk-val"
                readOnly={modalMode === 'VIEW'}
                placeholder={
                  roleMode
                    ? 'Example: Purchase'
                    : ownerMode
                      ? 'e.g. Jasvi Creation, JASVI INDUSTRIES, D.S. Engineering (or *)'
                      : 'Enter a meaningful value'
                }
                value={modalItem?.lookupValue ?? ''}
                onChange={(e) => { setErrValue(null); setModalItem((p) => ({ ...p, lookupValue: e.target.value })); }}
              />
            </FormField>
            <FormField
              label={ownerMode ? 'Machine ID' : 'Functional Description'}
              icon="folder"
              htmlFor="lk-desc"
            >
              <ErpTextarea
                id="lk-desc"
                readOnly={modalMode === 'VIEW'}
                placeholder={
                  ownerMode
                    ? 'Machine ID — or * / blank for any machine'
                    : 'Describe where this dropdown value is utilized (optional)'
                }
                value={modalItem?.description ?? ''}
                onChange={(e) => setModalItem((p) => ({ ...p, description: e.target.value }))}
              />
            </FormField>
          </div>

          <div className="erp-settings-subcard space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-bold">2. DISPLAY HIERARCHY &amp; AVAILABILITY RULES</span>
              <StatusBadge status="Ordering & Scope" tone="purple" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <FormField
                label="Display Order Position"
                icon="layers"
                htmlFor="lk-order"
                hint="Controls sort sequence inside application dropdowns"
              >
                <ErpInput
                  id="lk-order"
                  type="number"
                  min="1"
                  max="999"
                  readOnly={modalMode === 'VIEW'}
                  value={String(modalItem?.displayOrder ?? 1)}
                  onChange={(e) => setModalItem((p) => ({ ...p, displayOrder: Number(e.target.value) || 1 }))}
                />
              </FormField>
              <div className="space-y-1">
                <div className="font-semibold">Active Availability</div>
                <ErpToggleSwitch
                  checked={modalItem?.active !== false}
                  disabled={modalMode === 'VIEW'}
                  onChange={(v) => setModalItem((p) => ({ ...p, active: v }))}
                  label="Active in application dropdowns"
                  tone="success"
                />
                <div className="erp-field-hint">Inactive values remain preserved in historical records but cannot be chosen for new entries.</div>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <ErpButton roleVariant="ghost" onClick={() => { setModalMode(null); setModalItem(null); setErrValue(null); }}>
              {modalMode === 'VIEW' ? 'Close' : 'Cancel'}
            </ErpButton>
            {modalMode !== 'VIEW' ? (
              <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveLookupMut.isPending}>
                {saveLookupMut.isPending ? 'Saving...' : modalMode === 'EDIT' ? 'Update Master' : 'Save Master'}
              </ErpButton>
            ) : null}
          </div>
        </form>
      </ModalFrame>

      <ModalFrame
        open={Boolean(toggleConfirm)}
        title={toggleConfirm?.active === false ? 'Reactivate Master Record' : 'Deactivate Master Record'}
        icon={toggleConfirm?.active === false ? 'approve' : 'warning'}
        size="sm"
        onClose={() => setToggleConfirm(null)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setToggleConfirm(null)}>No</ErpButton>
            <ErpButton
              roleVariant={toggleConfirm?.active === false ? 'save' : 'delete'}
              size="sm"
              disabled={toggleActiveMut.isPending}
              onClick={() => { if (toggleConfirm) toggleActiveMut.mutate(toggleConfirm); }}
            >
              Yes
            </ErpButton>
          </div>
        }
      >
        <p className="text-xs m-0">
          {toggleConfirm?.active === false
            ? `Reactivate '${toggleConfirm?.lookupValue}' for future use?`
            : `Deactivate '${toggleConfirm?.lookupValue}'? Existing records will keep this value, but it will not be offered for future use.`}
        </p>
      </ModalFrame>

      <ModalFrame open={ownerInfoOpen} title="Super Admin Access Table Guide" icon="security" size="sm" onClose={() => setOwnerInfoOpen(false)}>
        <div className="space-y-2 text-xs leading-relaxed">
          <div className="font-bold">How to Add an Entry</div>
          <ul className="m-0 pl-4 space-y-1">
            <li>Set <strong>Company Name</strong> to the exact registered company name (or <code>*</code> for any company).</li>
            <li>Set <strong>Machine ID</strong> to the authorized hardware ID (or <code>*</code> / blank for any machine).</li>
            <li>Save to immediately grant or restrict Super Admin access scope.</li>
          </ul>
          <div className="erp-settings-impact">
            <strong>Security Guarantee:</strong> Only <code>SUPER_ADMIN</code> accounts can view or modify this table.
          </div>
        </div>
      </ModalFrame>
    </>
  );
}
