import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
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
import type {
  MasterCategoryDto,
  MasterLookupDto,
  ReferenceFormatsResponse,
} from '../../core/api/governanceTypes';
import { triggerCsvDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf } from '../../core/export/exportRegister';
import { useSettings } from '../../core/settings/settingsStore';

type LookupModalMode = 'CREATE' | 'EDIT' | 'VIEW';

function isRoleCategory(name: string): boolean {
  return name.trim().toUpperCase() === 'ROLE';
}

function isSuperAdminAccessCategory(name: string): boolean {
  const up = name.trim().toUpperCase();
  return up === 'SUPER ADMIN ACCESS' || up === 'SUPERADMIN_ACCESS';
}

export function MasterDataPage() {
  const [selectedCategory, setSelectedCategory] = useState('');
  const [categorySearch, setCategorySearch] = useState('');
  const [valueSearch, setValueSearch] = useState('');
  const [page, setPage] = useState(1);
  const [modalMode, setModalMode] = useState<LookupModalMode | null>(null);
  const [modalItem, setModalItem] = useState<Partial<MasterLookupDto> | null>(null);
  const [toggleConfirm, setToggleConfirm] = useState<MasterLookupDto | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncPattern, setSyncPattern] = useState('DD-MM-YYYY');
  const [syncDelimiter, setSyncDelimiter] = useState('/');
  const [syncSeqWidth, setSyncSeqWidth] = useState('XXXX');
  const [ownerInfoOpen, setOwnerInfoOpen] = useState(false);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { state: settings } = useSettings();

  const categoriesQuery = useQuery({
    queryKey: ['master', 'categories'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<MasterCategoryDto[]>('/api/master/categories', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => `${c.categoryName} ${c.categoryCode} ${c.description ?? ''}`.toLowerCase().includes(q));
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

  const refFormatsQuery = useQuery({
    queryKey: ['master', 'reference-formats'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ReferenceFormatsResponse>('/api/master/reference-formats', { signal });
      return res.data?.formats ?? {};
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

  const openCreateModal = async () => {
    if (!activeCategoryName) return;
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
      return apiRequest('/api/master/lookups', {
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
      setModalMode(null);
      setModalItem(null);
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

  const syncRefsMut = useMutation({
    mutationFn: async () =>
      apiRequest<ReferenceFormatsResponse>('/api/master/reference-formats/sync-all', {
        method: 'POST',
        body: { pattern: syncPattern, delimiter: syncDelimiter, seqWidth: syncSeqWidth },
      }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Reference Formats Synchronized', body: `${syncPattern}${syncDelimiter}${syncSeqWidth}` });
      setSyncModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['master', 'reference-formats'] });
      void qc.invalidateQueries({ queryKey: ['reference-formats'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Sync Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const formatEntries = useMemo(() => Object.entries(refFormatsQuery.data ?? {}), [refFormatsQuery.data]);

  const exportCsv = () => {
    const codeHeader = roleMode ? 'Role Code' : 'Code';
    const valHeader = roleMode ? 'Role Name' : ownerMode ? 'Company Name' : 'Value';
    const descHeader = ownerMode ? 'Machine ID' : 'Description';
    triggerCsvDownload(
      `master-lookup-${activeCategoryName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`,
      [codeHeader, valHeader, descHeader, 'Display Order', 'Status'],
      filteredLookups.map((r) => [
        roleMode ? r.lookupValue.toUpperCase() : r.lookupCode,
        r.lookupValue,
        r.description ?? '',
        r.displayOrder ?? 1,
        r.active === false ? 'Inactive' : 'Active',
      ])
    );
  };

  const exportPdf = () =>
    openPrintableRegisterPdf({
      title: `Master Data — ${activeCategoryName}`,
      companyName: settings.companyName,
      subtitle: `${filteredLookups.length} lookup value(s)`,
      headers: [roleMode ? 'Role Code' : 'Code', roleMode ? 'Role Name' : ownerMode ? 'Company Name' : 'Value', ownerMode ? 'Machine ID' : 'Description', 'Order', 'Status'],
      rows: filteredLookups.map((r) => [
        roleMode ? r.lookupValue.toUpperCase() : r.lookupCode,
        r.lookupValue,
        r.description ?? '',
        String(r.displayOrder ?? 1),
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
        cell: ({ row }) => <span className="erp-fg-neutral">{row.original.description || '—'}</span>,
      },
      {
        accessorKey: 'active',
        header: 'Status',
        cell: ({ row }) => <StatusBadge status={row.original.active === false ? 'INACTIVE' : 'ACTIVE'} tone={row.original.active === false ? 'danger' : 'success'} />,
        meta: { align: 'center' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: 'view', label: 'View Details', icon: 'view', onSelect: () => { setModalMode('VIEW'); setModalItem(row.original); } },
              { id: 'edit', label: 'Edit Lookup', icon: 'edit', onSelect: () => { setModalMode('EDIT'); setModalItem(row.original); } },
              {
                id: 'toggle',
                label: row.original.active === false ? 'Reactivate Lookup' : 'Deactivate Lookup',
                icon: row.original.active === false ? 'approve' : 'cancel',
                dividerBefore: true,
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
    [roleMode, ownerMode]
  );

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!modalItem || modalMode === 'VIEW') return;
    if (!modalItem.lookupValue?.trim()) {
      pushToast({ tone: 'warning', title: 'Validation Error', body: 'Display Value is required.' });
      return;
    }
    saveLookupMut.mutate(modalItem);
  };

  const errMsg =
    categoriesQuery.error instanceof Error
      ? categoriesQuery.error.message
      : lookupsQuery.error instanceof Error
        ? lookupsQuery.error.message
        : refFormatsQuery.error instanceof Error
          ? refFormatsQuery.error.message
          : null;

  return (
    <>
      <WorkspaceSplitTemplate
        title="Master Data Management"
        subtitle="Manage lookup categories, master values, and canonical reference formats (/api/master/*)"
        icon="folder"
        actions={
          <div className="flex flex-wrap gap-2">
            {activeCategoryName ? (
              <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => void openCreateModal()}>
                Add Lookup
              </ErpButton>
            ) : null}
            {activeCategoryName ? <ExportMenu onExportExcel={exportCsv} onExportPdf={exportPdf} /> : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['master'] })}>
              Refresh
            </ErpButton>
          </div>
        }
        listPane={
          <div className="space-y-2">
            <div className="text-xs font-bold erp-fg-neutral uppercase px-1">Lookup Categories ({categories.length})</div>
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
                    className="w-full justify-start"
                    onClick={() => { setSelectedCategory(cat.categoryName); setPage(1); }}
                  >
                    <div className="flex flex-col items-start text-left w-full min-w-0">
                      <span className="truncate font-bold">{cat.categoryName}</span>
                      <span className="text-[10px] opacity-80">
                        {cat.activeValueCount ?? 0} active of {cat.valueCount ?? 0} • {cat.active === false ? 'INACTIVE' : 'ACTIVE'}
                      </span>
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

            <KpiCardRow
              items={[
                { id: 'cats', label: 'Categories', value: String(categories.length), icon: 'folder', tone: 'primary', sublabel: 'Total Categories' },
                { id: 'vals', label: 'Lookup Values', value: String(filteredLookups.length), icon: 'tag', tone: 'success', sublabel: 'Filtered Values' },
                { id: 'sel', label: 'Selected', value: activeCategoryName || '—', icon: 'layers', tone: 'purple', sublabel: activeCategoryObj?.active === false ? 'INACTIVE' : 'ACTIVE' },
                { id: 'sys', label: 'System Status', value: 'READY', icon: 'database', tone: 'orange', sublabel: 'Database Connected' },
              ]}
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <ErpIcon name="tag" size={16} tone="indigo" />
                <span>Lookup Values — {activeCategoryName || 'Select a category'}</span>
                {ownerMode ? (
                  <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setOwnerInfoOpen(true)}>
                    Machine ID Guide
                  </ErpButton>
                ) : null}
              </div>
              <div className="w-64">
                <ErpInput
                  placeholder="Search code, value or description..."
                  value={valueSearch}
                  onChange={(e) => { setValueSearch(e.target.value); setPage(1); }}
                />
              </div>
            </div>

            <ErpDataTable
              data={pagedLookups}
              columns={columns}
              isLoading={lookupsQuery.isLoading}
              onRowClick={(r) => { setModalMode('VIEW'); setModalItem(r); }}
              page={page}
              pageSize={pageSize}
              totalRows={filteredLookups.length}
              onPageChange={setPage}
              hideCsvButton
              onExportCsv={exportCsv}
              emptyMessage="No lookup values found."
            />

            <div className="erp-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-sm">
                  <ErpIcon name="sales" size={16} tone="primary" />
                  <span>Reference Formats ({formatEntries.length})</span>
                </div>
                <ErpButton roleVariant="save" size="sm" icon="refresh" onClick={() => setSyncModalOpen(true)}>
                  Sync All Schemes
                </ErpButton>
              </div>
              {formatEntries.length === 0 ? (
                <p className="text-xs erp-fg-neutral m-0">No reference format schemes returned.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                  {formatEntries.map(([k, v]) => (
                    <div key={k} className="erp-card p-2.5 flex items-center justify-between gap-2">
                      <span className="font-semibold erp-fg-neutral truncate">{k}</span>
                      <span className="erp-mono font-bold erp-fg-primary">{v}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        }
      />

      <ModalFrame
        open={Boolean(modalItem && modalMode)}
        title={
          modalMode === 'VIEW'
            ? `Lookup Details — ${modalItem?.lookupCode ?? ''}`
            : modalMode === 'EDIT'
              ? `Edit ${activeCategoryName}`
              : `Add ${activeCategoryName}`
        }
        subtitle={modalMode === 'CREATE' ? 'Server allocates the final sequential code atomically on save' : `Category: ${activeCategoryName}`}
        icon="tag"
        onClose={() => { setModalMode(null); setModalItem(null); }}
      >
        <form className="space-y-3" onSubmit={handleSave}>
          <FormField label={roleMode ? 'Role Code' : 'Master Code'} icon="tag" htmlFor="lk-code">
            <ErpInput
              id="lk-code"
              value={roleMode ? (modalItem?.lookupValue ?? '').toUpperCase() : (modalItem?.lookupCode ?? '')}
              readOnly={modalMode === 'VIEW' || roleMode || modalMode === 'CREATE'}
              placeholder="Auto-allocated on save"
              onChange={(e) => setModalItem((p) => ({ ...p, lookupCode: e.target.value }))}
            />
          </FormField>
          <FormField label={roleMode ? 'Role Name' : ownerMode ? 'Company Name' : 'Display Value'} icon="edit" required htmlFor="lk-val">
            <ErpInput
              id="lk-val"
              readOnly={modalMode === 'VIEW'}
              value={modalItem?.lookupValue ?? ''}
              onChange={(e) => setModalItem((p) => ({ ...p, lookupValue: e.target.value }))}
            />
          </FormField>
          <FormField label={ownerMode ? 'Machine ID' : 'Functional Description'} icon="folder" htmlFor="lk-desc">
            <ErpTextarea
              id="lk-desc"
              readOnly={modalMode === 'VIEW'}
              value={modalItem?.description ?? ''}
              onChange={(e) => setModalItem((p) => ({ ...p, description: e.target.value }))}
            />
          </FormField>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <FormField label="Display Order Position (1–999)" icon="layers" htmlFor="lk-order">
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
            <div className="pb-1">
              <ErpToggleSwitch
                checked={modalItem?.active !== false}
                disabled={modalMode === 'VIEW'}
                onChange={(v) => setModalItem((p) => ({ ...p, active: v }))}
                label="Active in application dropdowns"
                tone="success"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <ErpButton roleVariant="ghost" onClick={() => { setModalMode(null); setModalItem(null); }}>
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
        title={toggleConfirm?.active === false ? 'Reactivate Lookup Value' : 'Deactivate Lookup Value'}
        icon={toggleConfirm?.active === false ? 'approve' : 'warning'}
        size="sm"
        onClose={() => setToggleConfirm(null)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setToggleConfirm(null)}>Cancel</ErpButton>
            <ErpButton
              roleVariant={toggleConfirm?.active === false ? 'save' : 'delete'}
              size="sm"
              disabled={toggleActiveMut.isPending}
              onClick={() => { if (toggleConfirm) toggleActiveMut.mutate(toggleConfirm); }}
            >
              {toggleConfirm?.active === false ? 'Confirm Reactivate' : 'Confirm Deactivate'}
            </ErpButton>
          </div>
        }
      >
        <p className="text-xs m-0">
          {toggleConfirm?.active === false
            ? `Reactivate "${toggleConfirm?.lookupValue}" so it appears in dropdowns again?`
            : `Deactivate "${toggleConfirm?.lookupValue}"? Existing historical records remain intact (soft deactivation).`}
        </p>
      </ModalFrame>

      <ModalFrame
        open={syncModalOpen}
        title="Sync All Reference Format Schemes"
        subtitle="Warning: updates EVERY active numbering scheme across the ERP"
        icon="warning"
        size="sm"
        onClose={() => setSyncModalOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setSyncModalOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" size="sm" icon="refresh" disabled={syncRefsMut.isPending} onClick={() => syncRefsMut.mutate()}>
              {syncRefsMut.isPending ? 'Syncing...' : 'Confirm Sync All'}
            </ErpButton>
          </div>
        }
      >
        <div className="space-y-3">
          <FormField label="Date Pattern" htmlFor="rf-pat">
            <ErpSelect id="rf-pat" value={syncPattern} onChange={(e) => setSyncPattern(e.target.value)}>
              <option value="DD-MM-YYYY">DD-MM-YYYY</option>
              <option value="YYYY-MM-DD">YYYY-MM-DD</option>
              <option value="FY">FY</option>
              <option value="MM-YY">MM-YY</option>
            </ErpSelect>
          </FormField>
          <FormField label="Delimiter" htmlFor="rf-del">
            <ErpSelect id="rf-del" value={syncDelimiter} onChange={(e) => setSyncDelimiter(e.target.value)}>
              <option value="/">/ (Slash)</option>
              <option value="-">- (Hyphen)</option>
            </ErpSelect>
          </FormField>
          <FormField label="Sequence Width" htmlFor="rf-seq">
            <ErpSelect id="rf-seq" value={syncSeqWidth} onChange={(e) => setSyncSeqWidth(e.target.value)}>
              <option value="XXX">XXX (3 digits)</option>
              <option value="XXXX">XXXX (4 digits)</option>
              <option value="XXXXX">XXXXX (5 digits)</option>
            </ErpSelect>
          </FormField>
        </div>
      </ModalFrame>

      <ModalFrame open={ownerInfoOpen} title="Super Admin Access — Machine ID Guide" icon="security" size="sm" onClose={() => setOwnerInfoOpen(false)}>
        <p className="text-xs m-0 leading-relaxed">
          Each entry maps a <strong>Company Name</strong> to an authorized <strong>Machine ID</strong>. Only SUPER_ADMIN users can view or modify this category.
        </p>
      </ModalFrame>
    </>
  );
}
