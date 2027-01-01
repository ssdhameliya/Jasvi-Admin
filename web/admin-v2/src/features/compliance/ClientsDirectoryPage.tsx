import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ActionMenu } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { RegisterPageTemplate } from '../../components/templates/PageTemplates';
import { useToast } from '../../components/erp/ToastProvider';
import { useAppDialog } from '../../components/erp/dialogs/AppDialogProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useAuth } from '../../core/auth/permissions';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDateTime } from '../../core/clock/businessClock';

interface GstFilingStatusDto {
  financialYear: string;
  returnType: string;
  taxPeriod: string;
  dateOfFiling: string;
  status: string;
}

interface ClientDirectoryRowDto {
  id: number;
  clientName: string;
  tradeName?: string;
  legalName?: string;
  gstin?: string;
  stateCode?: string;
  address?: string;
  gstStatus?: string;
  taxpayerType?: string;
  registrationDate?: string;
  constitutionOfBusiness?: string;
  stateJurisdiction?: string;
  centerJurisdiction?: string;
  natureOfBusiness?: string;
  filingStatusJson?: string;
  templateCount: number;
  updatedAt?: string;
}

interface GstPortalProfileDto {
  gstin: string;
  legalName?: string;
  tradeName?: string;
  address?: string;
  status?: string;
  taxpayerType?: string;
  stateCode?: string;
  registrationDate?: string;
  constitutionOfBusiness?: string;
  stateJurisdiction?: string;
  centerJurisdiction?: string;
  natureOfBusiness?: string;
  filings?: GstFilingStatusDto[];
  isValid: boolean;
}

interface ClientProfileDraft {
  id: number | null;
  clientName: string;
  tallyCompanyName: string;
  gstin: string;
  tradeName: string;
  legalName: string;
  address: string;
  gstStatus: string;
  taxpayerType: string;
  registrationDate: string;
  constitutionOfBusiness: string;
  stateJurisdiction: string;
  centerJurisdiction: string;
  natureOfBusiness: string;
  filingStatusJson: string;
  stateCode: string;
  defaultMode: string;
  defaultPurchaseLedger: string;
  defaultRoundoffLedger: string;
  showGstColumns: boolean;
  showHsnColumn: boolean;
  showCostCenter: boolean;
  showPoReference: boolean;
}

const EMPTY_DRAFT: ClientProfileDraft = {
  id: null,
  clientName: '',
  tallyCompanyName: '',
  gstin: '',
  tradeName: '',
  legalName: '',
  address: '',
  gstStatus: '',
  taxpayerType: '',
  registrationDate: '',
  constitutionOfBusiness: '',
  stateJurisdiction: '',
  centerJurisdiction: '',
  natureOfBusiness: '',
  filingStatusJson: '',
  stateCode: '',
  defaultMode: 'ACCOUNTING_INVOICE',
  defaultPurchaseLedger: 'Purchase Accounts',
  defaultRoundoffLedger: 'Round Off',
  showGstColumns: true,
  showHsnColumn: true,
  showCostCenter: false,
  showPoReference: false,
};

function parseFilings(json?: string): GstFilingStatusDto[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    return Array.isArray(parsed) ? (parsed as GstFilingStatusDto[]) : [];
  } catch {
    return [];
  }
}

export function ClientsDirectoryPage() {
  const { pushToast } = useToast();
  const { confirm } = useAppDialog();
  const qc = useQueryClient();
  const { isAdmin, hasPermission } = useAuth();
  const { pending, consumeForView, openDeepLink } = useDeepLink();
  const canEdit = isAdmin || hasPermission('TALLY.CREATE') || hasPermission('TALLY.EDIT');
  const canDelete = isAdmin || hasPermission('TALLY.DELETE') || hasPermission('TALLY.EDIT');

  const [search, setSearch] = useState('');

  useEffect(() => {
    const dl = consumeForView('clients-directory');
    if (!dl?.reference) return;
    setSearch(dl.reference);
  }, [pending, consumeForView]);
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<ClientProfileDraft>(EMPTY_DRAFT);
  const [inspectRow, setInspectRow] = useState<ClientDirectoryRowDto | null>(null);

  const dirQ = useQuery({
    queryKey: ['tally', 'clients-directory'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ClientDirectoryRowDto[]>('/api/tally-automation/clients/directory', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = dirQ.data ?? [];
    if (!q) return list;
    return list.filter((r) =>
      `${r.clientName} ${r.tradeName ?? ''} ${r.legalName ?? ''} ${r.gstin ?? ''} ${r.stateCode ?? ''}`.toLowerCase().includes(q)
    );
  }, [dirQ.data, search]);

  const verifyMut = useMutation({
    mutationFn: async (gstin: string) =>
      (await apiRequest<GstPortalProfileDto>('/api/tally-automation/clients/verify-gstin', {
        method: 'POST',
        body: { gstin: gstin.trim().toUpperCase() },
      })).data,
    onSuccess: (d) => {
      if (!d || !d.isValid) {
        pushToast({ tone: 'warning', title: 'GSTIN Not Verified', body: 'Check the 15-character GSTIN and retry.' });
        return;
      }
      setDraft((p) => ({
        ...p,
        gstin: d.gstin || p.gstin,
        legalName: d.legalName || p.legalName,
        tradeName: d.tradeName || p.tradeName,
        clientName: p.clientName || d.tradeName || d.legalName || '',
        tallyCompanyName: p.tallyCompanyName || d.legalName || d.tradeName || '',
        address: d.address || p.address,
        gstStatus: d.status || p.gstStatus,
        taxpayerType: d.taxpayerType || p.taxpayerType,
        stateCode: d.stateCode || p.stateCode,
        registrationDate: d.registrationDate || p.registrationDate,
        constitutionOfBusiness: d.constitutionOfBusiness || p.constitutionOfBusiness,
        stateJurisdiction: d.stateJurisdiction || p.stateJurisdiction,
        centerJurisdiction: d.centerJurisdiction || p.centerJurisdiction,
        natureOfBusiness: d.natureOfBusiness || p.natureOfBusiness,
        filingStatusJson: d.filings ? JSON.stringify(d.filings) : p.filingStatusJson,
      }));
      pushToast({ tone: 'success', title: 'GSTIN Verified', body: d.legalName || d.gstin });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'GSTIN Verification Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!draft.clientName.trim()) throw new Error('Client Name is required.');
      return apiRequest('/api/tally-automation/profiles', {
        method: 'POST',
        body: { ...draft, clientName: draft.clientName.trim(), gstin: draft.gstin.trim().toUpperCase(), excelColumnMappingJson: '' },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: draft.id ? 'Client Profile Updated' : 'Client Profile Created' });
      setModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['tally'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delMut = useMutation({
    mutationFn: async (id: number) => apiRequest(`/api/tally-automation/profiles/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Client Profile Deleted' });
      void qc.invalidateQueries({ queryKey: ['tally'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const openEdit = (r: ClientDirectoryRowDto) => {
    setDraft({
      ...EMPTY_DRAFT,
      id: r.id,
      clientName: r.clientName ?? '',
      tallyCompanyName: r.legalName ?? r.clientName ?? '',
      gstin: r.gstin ?? '',
      tradeName: r.tradeName ?? '',
      legalName: r.legalName ?? '',
      address: r.address ?? '',
      gstStatus: r.gstStatus ?? '',
      taxpayerType: r.taxpayerType ?? '',
      registrationDate: r.registrationDate ?? '',
      constitutionOfBusiness: r.constitutionOfBusiness ?? '',
      stateJurisdiction: r.stateJurisdiction ?? '',
      centerJurisdiction: r.centerJurisdiction ?? '',
      natureOfBusiness: r.natureOfBusiness ?? '',
      filingStatusJson: r.filingStatusJson ?? '',
      stateCode: r.stateCode ?? '',
    });
    setModalOpen(true);
  };

  const totalTemplates = (dirQ.data ?? []).reduce((s, r) => s + Number(r.templateCount ?? 0), 0);
  const activeGstCount = (dirQ.data ?? []).filter((r) => (r.gstStatus ?? '').toUpperCase().includes('ACTIVE')).length;

  return (
    <>
      <RegisterPageTemplate
        title="Tally Clients Directory"
        subtitle="Manage GST-verified client profiles linked to Bill-to-Tally extraction templates"
        icon="supplier"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton size="sm" roleVariant="secondary" icon="folder" onClick={() => openDeepLink({ moduleKey: 'CLIENT_TEMPLATES', reference: '', source: 'Clients Directory' })}>
              Client Templates
            </ErpButton>
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void dirQ.refetch()}>
              Refresh
            </ErpButton>
            {canEdit ? (
              <ErpButton size="sm" roleVariant="primary" icon="create" onClick={() => { setDraft(EMPTY_DRAFT); setModalOpen(true); }}>
                Add Client
              </ErpButton>
            ) : null}
          </div>
        }
        kpis={
          <KpiCardRow
            items={[
              { id: 'cd-tot', label: 'Total Clients', value: String((dirQ.data ?? []).length), icon: 'supplier', tone: 'primary' },
              { id: 'cd-act', label: 'Active GSTIN', value: String(activeGstCount), icon: 'approve', tone: 'success' },
              { id: 'cd-tpl', label: 'Mapped Templates', value: String(totalTemplates), icon: 'folder', tone: 'purple' },
            ]}
          />
        }
        filters={
          <div className="max-w-sm">
            <ErpInput aria-label="Search clients" placeholder="Search client, trade name, GSTIN..." value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        }
        table={
          <ErpDataTable
            data={rows}
            isLoading={dirQ.isLoading}
            onRowClick={(r) => setInspectRow(r)}
            columns={[
              { accessorKey: 'clientName', header: 'Client Name', cell: ({ row }) => <span className="font-bold erp-fg-primary">{row.original.clientName}</span> },
              { accessorKey: 'gstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.gstin || '—'}</span> },
              { accessorKey: 'tradeName', header: 'Trade Name', cell: ({ row }) => row.original.tradeName || '—' },
              { accessorKey: 'stateCode', header: 'State', meta: { align: 'center' }, cell: ({ row }) => row.original.stateCode || '—' },
              { accessorKey: 'gstStatus', header: 'GST Status', meta: { align: 'center' }, cell: ({ row }) => <StatusBadge status={row.original.gstStatus || 'UNVERIFIED'} /> },
              { accessorKey: 'templateCount', header: 'Templates', meta: { align: 'right' }, cell: ({ row }) => String(row.original.templateCount ?? 0) },
              { accessorKey: 'updatedAt', header: 'Updated', cell: ({ row }) => (row.original.updatedAt ? formatBusinessDateTime(new Date(row.original.updatedAt)) : '—') },
              {
                id: 'actions',
                header: 'Actions',
                meta: { align: 'center' },
                cell: ({ row }) => {
                  const r = row.original;
                  return (
                    <ActionMenu
                      items={[
                        { id: 'view', label: 'GST Portal Profile', icon: 'view', onSelect: () => setInspectRow(r) },
                        {
                          id: 'tpl',
                          label: 'Open Templates',
                          icon: 'folder',
                          onSelect: () => openDeepLink({ moduleKey: 'CLIENT_TEMPLATES', recordId: r.id, reference: r.clientName, source: 'Clients Directory' }),
                        },
                        ...(canEdit ? [{ id: 'edit', label: 'Edit Profile', icon: 'edit' as const, onSelect: () => openEdit(r) }] : []),
                        ...(canDelete
                          ? [{
                              id: 'del',
                              label: 'Delete Client',
                              icon: 'delete' as const,
                              dividerBefore: true,
                              onSelect: async () => {
                                const ok = await confirm({
                                  title: 'Delete Client Profile',
                                  message: `Delete "${r.clientName}" and its links?`,
                                  confirmLabel: 'Delete',
                                });
                                if (ok) delMut.mutate(r.id);
                              },
                            }]
                          : []),
                      ]}
                    />
                  );
                },
              },
            ]}
            emptyMessage="No Tally client profiles registered yet."
          />
        }
      />

      <ModalFrame
        open={modalOpen}
        title={draft.id ? `Edit Client — ${draft.clientName}` : 'Add Tally Client Profile'}
        icon="supplier"
        size="lg"
        onClose={() => setModalOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="secondary" onClick={() => setModalOpen(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="save" icon="save" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
              Save Client
            </ErpButton>
          </div>
        }
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="GSTIN" icon="key" htmlFor="cd-gstin">
            <div className="flex gap-2">
              <ErpInput id="cd-gstin" value={draft.gstin} placeholder="24AAAAA0000A1Z5" onChange={(e) => setDraft((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} />
              <ErpButton size="sm" roleVariant="secondary" icon="search" disabled={!draft.gstin.trim() || verifyMut.isPending} onClick={() => verifyMut.mutate(draft.gstin)}>
                Verify
              </ErpButton>
            </div>
          </FormField>
          <FormField label="Client Display Name *" icon="supplier" htmlFor="cd-name">
            <ErpInput id="cd-name" value={draft.clientName} onChange={(e) => setDraft((p) => ({ ...p, clientName: e.target.value }))} />
          </FormField>
          <FormField label="Tally Company Name" icon="company" htmlFor="cd-tcomp">
            <ErpInput id="cd-tcomp" value={draft.tallyCompanyName} onChange={(e) => setDraft((p) => ({ ...p, tallyCompanyName: e.target.value }))} />
          </FormField>
          <FormField label="Trade Name" icon="company" htmlFor="cd-trade">
            <ErpInput id="cd-trade" value={draft.tradeName} onChange={(e) => setDraft((p) => ({ ...p, tradeName: e.target.value }))} />
          </FormField>
          <FormField label="Legal Name" icon="audit" htmlFor="cd-legal">
            <ErpInput id="cd-legal" value={draft.legalName} onChange={(e) => setDraft((p) => ({ ...p, legalName: e.target.value }))} />
          </FormField>
          <FormField label="State Code" icon="folder" htmlFor="cd-state">
            <ErpInput id="cd-state" value={draft.stateCode} placeholder="24" onChange={(e) => setDraft((p) => ({ ...p, stateCode: e.target.value }))} />
          </FormField>
          <FormField label="Default Voucher Mode" icon="transfer" htmlFor="cd-mode">
            <ErpSelect id="cd-mode" value={draft.defaultMode} onChange={(e) => setDraft((p) => ({ ...p, defaultMode: e.target.value }))}>
              <option value="ACCOUNTING_INVOICE">Accounting Invoice</option>
              <option value="ITEM_INVOICE">Item Invoice</option>
              <option value="JOURNAL">Journal</option>
            </ErpSelect>
          </FormField>
          <FormField label="Default Purchase Ledger" icon="ledger" htmlFor="cd-pled">
            <ErpInput id="cd-pled" value={draft.defaultPurchaseLedger} onChange={(e) => setDraft((p) => ({ ...p, defaultPurchaseLedger: e.target.value }))} />
          </FormField>
          <div className="md:col-span-2">
            <FormField label="Registered Address" icon="company" htmlFor="cd-addr">
              <ErpInput id="cd-addr" value={draft.address} onChange={(e) => setDraft((p) => ({ ...p, address: e.target.value }))} />
            </FormField>
          </div>
          <ErpToggleSwitch checked={draft.showGstColumns} onChange={(v) => setDraft((p) => ({ ...p, showGstColumns: v }))} label="Show GST Columns" tone="primary" />
          <ErpToggleSwitch checked={draft.showHsnColumn} onChange={(v) => setDraft((p) => ({ ...p, showHsnColumn: v }))} label="Show HSN Column" tone="primary" />
          <ErpToggleSwitch checked={draft.showCostCenter} onChange={(v) => setDraft((p) => ({ ...p, showCostCenter: v }))} label="Show Cost Center" tone="info" />
          <ErpToggleSwitch checked={draft.showPoReference} onChange={(v) => setDraft((p) => ({ ...p, showPoReference: v }))} label="Show PO Reference" tone="info" />
        </div>
      </ModalFrame>

      <ModalFrame
        open={Boolean(inspectRow)}
        title={`GST Profile — ${inspectRow?.clientName ?? ''}`}
        subtitle={inspectRow?.gstin ?? ''}
        icon="tax"
        size="lg"
        onClose={() => setInspectRow(null)}
      >
        {inspectRow ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">Legal Name</div><div className="font-bold">{inspectRow.legalName || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Trade Name</div><div className="font-bold">{inspectRow.tradeName || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Status</div><div><StatusBadge status={inspectRow.gstStatus || 'UNVERIFIED'} /></div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Taxpayer Type</div><div>{inspectRow.taxpayerType || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Registration Date</div><div>{inspectRow.registrationDate || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Constitution</div><div>{inspectRow.constitutionOfBusiness || '—'}</div></div>
              <div className="erp-card p-2 md:col-span-3"><div className="erp-fg-neutral">Address</div><div>{inspectRow.address || '—'}</div></div>
            </div>
            {parseFilings(inspectRow.filingStatusJson).length > 0 ? (
              <ErpDataTable
                data={parseFilings(inspectRow.filingStatusJson).map((f, i) => ({ ...f, id: i }))}
                columns={[
                  { accessorKey: 'financialYear', header: 'FY' },
                  { accessorKey: 'returnType', header: 'Return' },
                  { accessorKey: 'taxPeriod', header: 'Period' },
                  { accessorKey: 'dateOfFiling', header: 'Filed Date' },
                  { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status} />, meta: { align: 'center' } },
                ]}
                emptyMessage="No filing history."
              />
            ) : null}
          </div>
        ) : null}
      </ModalFrame>
    </>
  );
}
