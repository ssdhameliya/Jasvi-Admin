import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import { ErpButton, ErpInput, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { KpiCardRow, type KpiCardItem } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
import type {
  Supplier360ContactRow,
  Supplier360NoteRow,
  Supplier360PaymentRow,
  Supplier360PurchaseRow,
  Supplier360Summary,
} from '../../core/api/purchaseTypes';
import { formatBusinessDate, formatInr } from '../../core/clock/businessClock';
import { triggerCsvDownload } from '../../core/export/exportCsv';
import { recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { validateGstin } from '../../core/validation/gstin';

interface CommPrefsDto { partyId?: number; autoCcBccEnabled: boolean; defaultCc: string; defaultBcc: string; defaultWhatsappCopy: string; }
interface SupplierDocDto { id: number; fileName?: string; createdAt?: string; createdBy?: string; }

interface PartyRow {
  id: number;
  partyCode?: string;
  name?: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  gstin?: string;
  address?: string;
  openingBalance?: number;
  active?: boolean;
  enquiryOnly?: boolean;
  rowVersion?: number;
}

export function SuppliersPage() {
  const [search, setSearch] = useState('');
  const [missingGstinOnly, setMissingGstinOnly] = useState(false);
  const [selectedRow, setSelectedRow] = useState<PartyRow | null>(null);
  const [editModal, setEditModal] = useState<Partial<PartyRow> | null>(null);
  const [sup360, setSup360] = useState<PartyRow | null>(null);
  const [tab360, setTab360] = useState<'OVERVIEW' | 'CONTACTS' | 'PURCHASES' | 'PAYMENTS' | 'NOTES' | 'DOCUMENTS'>('OVERVIEW');
  const [contactForm, setContactForm] = useState({ name: '', designation: '', department: '', mobile: '', email: '' });
  const [commPrefs, setCommPrefs] = useState<CommPrefsDto>({ autoCcBccEnabled: true, defaultCc: '', defaultBcc: '', defaultWhatsappCopy: '' });
  const [noteText, setNoteText] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { openDeepLink } = useDeepLink();

  const query = useQuery({
    queryKey: ['master', 'parties', 'SUPPLIER'],
    queryFn: async ({ signal }) => (await apiRequest<PartyRow[]>('/api/master/parties?type=SUPPLIER', { signal })).data ?? [],
  });

  const supId = sup360?.id;
  const summaryQ = useQuery({
    queryKey: ['supplier-360', supId, 'summary'],
    enabled: Boolean(supId),
    queryFn: async ({ signal }) => (await apiRequest<Supplier360Summary>(`/api/supplier-360/${supId}/summary`, { signal })).data,
  });
  const contactsQ = useQuery({
    queryKey: ['supplier-360', supId, 'contacts'],
    enabled: Boolean(supId) && tab360 === 'CONTACTS',
    queryFn: async ({ signal }) => (await apiRequest<Supplier360ContactRow[]>(`/api/supplier-360/${supId}/contacts`, { signal })).data ?? [],
  });
  const purchasesQ = useQuery({
    queryKey: ['supplier-360', supId, 'purchases'],
    enabled: Boolean(supId) && tab360 === 'PURCHASES',
    queryFn: async ({ signal }) => (await apiRequest<Supplier360PurchaseRow[]>(`/api/supplier-360/${supId}/purchases`, { signal })).data ?? [],
  });
  const paymentsQ = useQuery({
    queryKey: ['supplier-360', supId, 'payments'],
    enabled: Boolean(supId) && tab360 === 'PAYMENTS',
    queryFn: async ({ signal }) => (await apiRequest<Supplier360PaymentRow[]>(`/api/supplier-360/${supId}/payments`, { signal })).data ?? [],
  });
  const notesQ = useQuery({
    queryKey: ['supplier-360', supId, 'notes'],
    enabled: Boolean(supId) && tab360 === 'NOTES',
    queryFn: async ({ signal }) => (await apiRequest<Supplier360NoteRow[]>(`/api/supplier-360/${supId}/notes`, { signal })).data ?? [],
  });
  const docsQ = useQuery({
    queryKey: ['supplier-360', supId, 'documents'],
    enabled: Boolean(supId) && tab360 === 'DOCUMENTS',
    queryFn: async ({ signal }) => (await apiRequest<SupplierDocDto[]>(`/api/support/documents/SUPPLIER/${supId}/attachments`, { signal })).data ?? [],
  });
  const commPrefsQ = useQuery({
    queryKey: ['party-comm-prefs', supId],
    enabled: Boolean(supId) && tab360 === 'CONTACTS',
    queryFn: async ({ signal }) => (await apiRequest<Partial<CommPrefsDto>>(`/api/party-communication-prefs/${supId}`, { signal })).data,
  });

  useEffect(() => {
    if (!supId || !commPrefsQ.data) return;
    setCommPrefs({
      partyId: supId,
      autoCcBccEnabled: commPrefsQ.data.autoCcBccEnabled !== false,
      defaultCc: commPrefsQ.data.defaultCc ?? '',
      defaultBcc: commPrefsQ.data.defaultBcc ?? '',
      defaultWhatsappCopy: commPrefsQ.data.defaultWhatsappCopy ?? '',
    });
  }, [supId, commPrefsQ.data]);

  const saveCommPrefsMut = useMutation({
    mutationFn: async () => {
      if (!supId) return;
      return apiRequest(`/api/party-communication-prefs/${supId}`, { method: 'PUT', body: { ...commPrefs, partyId: supId } });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'CC / BCC Preferences Saved' });
      void qc.invalidateQueries({ queryKey: ['party-comm-prefs', supId] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delContactMut = useMutation({
    mutationFn: async (c: Supplier360ContactRow) =>
      apiRequest(`/api/supplier-360/${supId}/contacts/${c.id}?rowVersion=${c.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Contact Deleted' });
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'contacts'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delNoteMut = useMutation({
    mutationFn: async (n: Supplier360NoteRow) =>
      apiRequest(`/api/supplier-360/${supId}/notes/${n.id}?rowVersion=${n.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Note Deleted' });
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'notes'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const uploadDocMut = useMutation({
    mutationFn: async () => {
      if (!supId || !docFile) throw new Error('Select a file to upload.');
      return uploadBinary(`/api/support/documents/SUPPLIER/${supId}/attachment-file?rowVersion=0`, docFile, docFile.name);
    },
    onSuccess: () => {
      setDocFile(null);
      pushToast({ tone: 'success', title: 'Document Uploaded' });
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'documents'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Upload Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveMut = useMutation({
    mutationFn: async (p: Partial<PartyRow>) => {
      if (!p.name?.trim()) throw new Error('Supplier name is required.');
      if (p.gstin?.trim()) {
        const check = validateGstin(p.gstin);
        if (!check.valid) throw new Error(check.error ?? 'Invalid GSTIN');
      }
      return apiRequest('/api/master/parties?type=SUPPLIER', {
        method: p.id !== undefined ? 'PUT' : 'POST',
        body: {
          id: p.id,
          partyType: 'SUPPLIER',
          partyCode: p.partyCode ?? '',
          name: p.name.trim(),
          contactPerson: p.contactPerson ?? '',
          email: p.email ?? '',
          phone: p.phone ?? '',
          gstin: (p.gstin ?? '').trim().toUpperCase(),
          address: p.address ?? '',
          openingBalance: Number(p.openingBalance ?? 0),
          active: p.active ?? true,
          rowVersion: p.rowVersion ?? 0,
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Supplier Saved' });
      setEditModal(null);
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'SUPPLIER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteMut = useMutation({
    mutationFn: async (row: PartyRow) => apiRequest(`/api/master/parties/${row.id}?rowVersion=${row.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Supplier Deleted' });
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'SUPPLIER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveContactMut = useMutation({
    mutationFn: async () => {
      if (!supId || !contactForm.name.trim()) throw new Error('Contact name is required.');
      return apiRequest(`/api/supplier-360/${supId}/contacts`, {
        method: 'POST',
        body: { ...contactForm, primary: false, emailRecipient: true, whatsappRecipient: false, notes: '', rowVersion: 0 },
      });
    },
    onSuccess: () => {
      setContactForm({ name: '', designation: '', department: '', mobile: '', email: '' });
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'contacts'] });
      pushToast({ tone: 'success', title: 'Contact Added' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Contact Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveNoteMut = useMutation({
    mutationFn: async () => {
      if (!supId || !noteText.trim()) throw new Error('Note text is required.');
      return apiRequest(`/api/supplier-360/${supId}/notes`, { method: 'POST', body: { note: noteText.trim(), rowVersion: 0 } });
    },
    onSuccess: () => {
      setNoteText('');
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'notes'] });
      pushToast({ tone: 'success', title: 'Note Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Note Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const all = query.data ?? [];
  const filtered = all.filter((r) => {
    if (missingGstinOnly && !r.enquiryOnly && (r.gstin ?? '').trim()) return false;
    const q = search.trim().toLowerCase();
    return !q || `${r.partyCode ?? ''} ${r.name ?? ''} ${r.contactPerson ?? ''} ${r.email ?? ''} ${r.phone ?? ''} ${r.gstin ?? ''}`.toLowerCase().includes(q);
  });

  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Suppliers', value: String(all.length), icon: 'supplier', tone: 'primary', sublabel: 'Master records' },
    { id: 'act', label: 'Active', value: String(all.filter((x) => x.active !== false).length), icon: 'approve', tone: 'success', sublabel: 'Currently active' },
    { id: 'gst', label: 'GST Registered', value: String(all.filter((x) => (x.gstin ?? '').trim().length >= 15).length), icon: 'tax', tone: 'orange', sublabel: 'GSTIN available' },
    { id: 'bal', label: 'Opening Balance', value: formatInr(all.reduce((s, x) => s + Number(x.openingBalance ?? 0), 0)), icon: 'wallet', tone: 'purple', sublabel: 'Combined opening balance' },
  ];

  const columns = useMemo<ColumnDef<PartyRow>[]>(
    () => [
      { accessorKey: 'partyCode', header: 'Supplier Code', cell: ({ row }) => <span className="erp-mono erp-fg-orange font-bold">{row.original.partyCode}</span> },
      { accessorKey: 'name', header: 'Supplier Name' },
      { accessorKey: 'contactPerson', header: 'Contact Person', cell: ({ row }) => row.original.contactPerson || '—' },
      { accessorKey: 'phone', header: 'Mobile', cell: ({ row }) => row.original.phone || '—' },
      { accessorKey: 'email', header: 'Email', cell: ({ row }) => row.original.email || '—' },
      { accessorKey: 'gstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.gstin || '—'}</span> },
      { accessorKey: 'address', header: 'Address', cell: ({ row }) => row.original.address || '—' },
      { accessorKey: 'openingBalance', header: 'Opening Balance', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.openingBalance ?? 0)}</span>, meta: { align: 'right' } },
      { id: 'active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active === false ? 'INACTIVE' : 'ACTIVE'} tone={row.original.active === false ? 'neutral' : 'success'} />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu items={[
            { id: '360', label: 'Supplier 360°', icon: 'view', onSelect: () => { setTab360('OVERVIEW'); setSup360(row.original); } },
            { id: 'newp', label: 'New Purchase', icon: 'purchase', onSelect: () => openDeepLink({ moduleKey: 'PURCHASE', reference: '', source: 'Suppliers Master' }) },
            { id: 'edit', label: 'Edit Supplier', icon: 'edit', onSelect: () => setEditModal(row.original) },
            { id: 'del', label: 'Delete', icon: 'delete', dividerBefore: true, onSelect: () => { if (window.confirm(`Delete supplier "${row.original.name}"?`)) deleteMut.mutate(row.original); } },
          ]} />
        ),
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const exportCsv = () => {
    const fileName = 'suppliers-master.csv';
    triggerCsvDownload(
      fileName,
      ['Supplier Code', 'Supplier Name', 'Contact Person', 'Mobile', 'Email', 'GSTIN', 'Address', 'Opening Balance', 'Status'],
      filtered.map((r) => [r.partyCode, r.name, r.contactPerson, r.phone, r.email, r.gstin, r.address, r.openingBalance ?? 0, r.active === false ? 'INACTIVE' : 'ACTIVE'])
    );
    recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'SUPPLIER', fileName, status: 'COMPLETED' });
  };

  const s = summaryQ.data;

  return (
    <>
      <MasterCrudTemplate
        title="Suppliers Master"
        subtitle="Manage supplier contacts, tax details and opening balances"
        icon="supplier"
        actions={
          <div className="flex flex-wrap gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setEditModal({})}>New Supplier</ErpButton>
          </div>
        }
        toolbar={
          <div className="space-y-2.5">
            <KpiCardRow items={kpis} />
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-56">
                <ErpInput placeholder="Search code, supplier, phone, email or GSTIN..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <ErpButton size="sm" roleVariant={missingGstinOnly ? 'warning' : 'ghost'} icon="filter" onClick={() => setMissingGstinOnly((v) => !v)}>
                Enquiry / Missing GSTIN
              </ErpButton>
              <ErpButton size="sm" roleVariant="primary" icon="view" disabled={!selectedRow} onClick={() => { if (selectedRow) { setTab360('OVERVIEW'); setSup360(selectedRow); } }}>360° View</ErpButton>
              <ErpButton size="sm" roleVariant="save" icon="purchase" onClick={() => openDeepLink({ moduleKey: 'PURCHASE', reference: '', source: 'Suppliers Master' })}>New Purchase</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="edit" disabled={!selectedRow} onClick={() => { if (selectedRow) setEditModal(selectedRow); }}>Edit</ErpButton>
              <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={!selectedRow} onClick={() => { if (selectedRow && window.confirm(`Delete supplier "${selectedRow.name}"?`)) deleteMut.mutate(selectedRow); }}>Delete</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="import" onClick={() => openDeepLink({ moduleKey: 'IMPORT', reference: 'suppliers', source: 'Suppliers Master' })}>Import Excel</ErpButton>
              <ExportMenu onExportExcel={exportCsv} />
            </div>
          </div>
        }
        content={<ErpDataTable data={filtered} columns={columns} isLoading={query.isLoading} onRowClick={(r) => { setSelectedRow(r); setTab360('OVERVIEW'); setSup360(r); }} hideCsvButton onExportCsv={exportCsv} emptyMessage="No suppliers found." />}
      />

      <ModalFrame open={Boolean(editModal)} title={editModal?.id !== undefined ? 'Edit Supplier' : 'New Supplier'} icon="supplier" onClose={() => setEditModal(null)}>
        <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); if (editModal) saveMut.mutate(editModal); }}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Supplier Code" icon="tag" htmlFor="su-code"><ErpInput id="su-code" value={editModal?.partyCode ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, partyCode: e.target.value }))} /></FormField>
            <FormField label="Supplier Name" icon="supplier" required htmlFor="su-name"><ErpInput id="su-name" value={editModal?.name ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, name: e.target.value }))} /></FormField>
            <FormField label="Contact Person" icon="customer" htmlFor="su-cp"><ErpInput id="su-cp" value={editModal?.contactPerson ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, contactPerson: e.target.value }))} /></FormField>
            <FormField label="Mobile" icon="phone" htmlFor="su-ph"><ErpInput id="su-ph" value={editModal?.phone ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, phone: e.target.value }))} /></FormField>
            <FormField label="Email" icon="email" htmlFor="su-em"><ErpInput id="su-em" type="email" value={editModal?.email ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, email: e.target.value }))} /></FormField>
            <FormField label="GSTIN" icon="company" htmlFor="su-gst"><ErpInput id="su-gst" value={editModal?.gstin ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, gstin: e.target.value.toUpperCase() }))} /></FormField>
            <FormField label="Opening Balance" icon="wallet" htmlFor="su-ob"><ErpInput id="su-ob" type="number" step="0.01" value={String(editModal?.openingBalance ?? 0)} onChange={(e) => setEditModal((p) => ({ ...p, openingBalance: Number(e.target.value) || 0 }))} /></FormField>
          </div>
          <FormField label="Address" icon="folder" htmlFor="su-addr"><ErpTextarea id="su-addr" value={editModal?.address ?? ''} onChange={(e) => setEditModal((p) => ({ ...p, address: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setEditModal(null)}>Cancel</ErpButton>
            <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveMut.isPending}>Save Supplier</ErpButton>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(sup360)} size="workspace" title={`Supplier 360° — ${sup360?.name ?? ''}`} subtitle={`${sup360?.partyCode ?? ''} ${sup360?.gstin ? `• ${sup360.gstin}` : ''}`} icon="view" onClose={() => setSup360(null)}>
        <div className="space-y-4">
          <KpiCardRow
            items={[
              { id: 'out', label: 'Outstanding Payable', value: formatInr(Number(s?.outstandingPayable ?? 0)), icon: 'wallet', tone: 'primary' },
              { id: 'cnt', label: 'Purchase Documents', value: String(s?.purchaseCount ?? 0), icon: 'purchase', tone: 'success' },
              { id: 'tot', label: 'Total Purchases', value: formatInr(Number(s?.totalPurchases ?? 0)), icon: 'amount', tone: 'purple' },
              { id: 'lp', label: 'Last Payment', value: formatInr(Number(s?.lastPaymentAmount ?? 0)), icon: 'payment', tone: 'orange', sublabel: formatBusinessDate(s?.lastPaymentDate) },
            ]}
          />

          <div className="flex flex-wrap gap-2">
            {(['OVERVIEW', 'CONTACTS', 'PURCHASES', 'PAYMENTS', 'NOTES', 'DOCUMENTS'] as const).map((t) => (
              <ErpButton key={t} size="sm" roleVariant={tab360 === t ? 'primary' : 'secondary'} onClick={() => setTab360(t)}>
                {t.charAt(0) + t.slice(1).toLowerCase()}
              </ErpButton>
            ))}
          </div>

          {tab360 === 'OVERVIEW' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              <div className="erp-card p-3 space-y-2">
                <div className="font-bold">Recent Purchases</div>
                {(s?.recentPurchases ?? []).map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 border-b pb-1.5">
                    <div><strong className="erp-mono erp-fg-orange">{p.invoiceNo}</strong> • {formatBusinessDate(p.invoiceDate)}</div>
                    <div className="flex items-center gap-2">
                      <span className="erp-mono">{formatInr(Number(p.totalAmount ?? 0))}</span>
                      <ErpButton size="sm" roleVariant="view" onClick={() => { setSup360(null); openDeepLink({ moduleKey: 'PURCHASE', reference: p.invoiceNo, source: 'Supplier 360' }); }}>Open</ErpButton>
                    </div>
                  </div>
                ))}
                {!(s?.recentPurchases?.length) ? <div className="erp-fg-neutral">No recent purchases.</div> : null}
              </div>
              <div className="erp-card p-3 space-y-2">
                <div className="font-bold">Recent Payments</div>
                {(s?.recentPayments ?? []).map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-2 border-b pb-1.5">
                    <div><strong className="erp-mono erp-fg-primary">{p.invoiceNo}</strong> • {formatBusinessDate(p.paymentDate)} • {p.paymentMode}</div>
                    <strong className="erp-mono erp-fg-success">{formatInr(Number(p.amount ?? 0))}</strong>
                  </div>
                ))}
                {!(s?.recentPayments?.length) ? <div className="erp-fg-neutral">No recent payments.</div> : null}
              </div>
            </div>
          ) : null}

          {tab360 === 'CONTACTS' ? (
            <div className="space-y-3 text-xs">
              <div className="erp-card p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ErpButton size="sm" roleVariant={commPrefs.autoCcBccEnabled ? 'primary' : 'ghost'} onClick={() => setCommPrefs((p) => ({ ...p, autoCcBccEnabled: !p.autoCcBccEnabled }))}>
                    {commPrefs.autoCcBccEnabled ? 'Auto CC / BCC & WA Copy: ON' : 'Auto CC / BCC & WA Copy: OFF'}
                  </ErpButton>
                  <ErpButton size="sm" roleVariant="save" icon="save" onClick={() => saveCommPrefsMut.mutate()}>Save CC / BCC</ErpButton>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <FormField label="Default Email CC" htmlFor="sup-cc"><ErpInput id="sup-cc" value={commPrefs.defaultCc} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultCc: e.target.value }))} /></FormField>
                  <FormField label="Default Email BCC" htmlFor="sup-bcc"><ErpInput id="sup-bcc" value={commPrefs.defaultBcc} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultBcc: e.target.value }))} /></FormField>
                  <FormField label="WhatsApp Copy Numbers" htmlFor="sup-wa"><ErpInput id="sup-wa" value={commPrefs.defaultWhatsappCopy} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultWhatsappCopy: e.target.value }))} /></FormField>
                </div>
              </div>
              <form className="erp-card p-3 grid grid-cols-1 sm:grid-cols-6 gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); saveContactMut.mutate(); }}>
                <FormField label="Name" required htmlFor="sc-n"><ErpInput id="sc-n" value={contactForm.name} onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))} /></FormField>
                <FormField label="Designation" htmlFor="sc-d"><ErpInput id="sc-d" value={contactForm.designation} onChange={(e) => setContactForm((p) => ({ ...p, designation: e.target.value }))} /></FormField>
                <FormField label="Department" htmlFor="sc-dp"><ErpInput id="sc-dp" value={contactForm.department} onChange={(e) => setContactForm((p) => ({ ...p, department: e.target.value }))} /></FormField>
                <FormField label="Mobile" htmlFor="sc-m"><ErpInput id="sc-m" value={contactForm.mobile} onChange={(e) => setContactForm((p) => ({ ...p, mobile: e.target.value }))} /></FormField>
                <FormField label="Email" htmlFor="sc-e"><ErpInput id="sc-e" value={contactForm.email} onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))} /></FormField>
                <ErpButton type="submit" size="sm" roleVariant="create" icon="create">Add Contact</ErpButton>
              </form>
              <div className="space-y-1.5">
                {(contactsQ.data ?? []).map((c) => (
                  <div key={c.id} className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div><strong>{c.name}</strong> {c.designation ? `• ${c.designation}` : ''} {c.department ? `(${c.department})` : ''}</div>
                    <div className="flex items-center gap-2">
                      <span className="erp-fg-neutral">{c.mobile} {c.email ? `• ${c.email}` : ''}</span>
                      <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => delContactMut.mutate(c)}>Delete</ErpButton>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {tab360 === 'PURCHASES' ? (
            <ErpDataTable
              data={purchasesQ.data ?? []}
              columns={[
                { accessorKey: 'invoiceNo', header: 'Purchase No.', cell: ({ row }) => <ErpButton size="sm" roleVariant="ghost" onClick={() => { setSup360(null); openDeepLink({ moduleKey: 'PURCHASE', reference: row.original.invoiceNo, source: 'Supplier 360' }); }}><span className="erp-mono erp-fg-orange font-bold">{row.original.invoiceNo}</span></ErpButton> },
                { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' },
                { accessorKey: 'totalAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono">{formatInr(Number(row.original.totalAmount ?? 0))}</span>, meta: { align: 'right' } },
                { accessorKey: 'paidAmount', header: 'Paid', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(Number(row.original.paidAmount ?? 0))}</span>, meta: { align: 'right' } },
                { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(Number(row.original.outstanding ?? 0))}</span>, meta: { align: 'right' } },
                { accessorKey: 'paymentStatus', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.paymentStatus ?? 'PENDING'} />, meta: { align: 'center' } },
              ]}
              emptyMessage="No purchases found for this supplier."
            />
          ) : null}

          {tab360 === 'PAYMENTS' ? (
            <ErpDataTable
              data={paymentsQ.data ?? []}
              columns={[
                { accessorKey: 'paymentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.paymentDate) },
                { accessorKey: 'invoiceNo', header: 'Purchase', cell: ({ row }) => <ErpButton size="sm" roleVariant="ghost" onClick={() => { setSup360(null); openDeepLink({ moduleKey: 'PURCHASE', reference: row.original.invoiceNo, source: 'Supplier 360' }); }}><span className="erp-mono erp-fg-indigo">{row.original.invoiceNo}</span></ErpButton> },
                { accessorKey: 'paymentMode', header: 'Mode' },
                { accessorKey: 'referenceNo', header: 'Reference', cell: ({ row }) => row.original.referenceNo || '—' },
                { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(Number(row.original.amount ?? 0))}</span>, meta: { align: 'right' } },
                { accessorKey: 'notes', header: 'Notes', cell: ({ row }) => row.original.notes || '—' },
              ]}
              emptyMessage="No payments found for this supplier."
            />
          ) : null}

          {tab360 === 'NOTES' ? (
            <div className="space-y-3 text-xs">
              <form className="flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveNoteMut.mutate(); }}>
                <div className="flex-1"><ErpInput placeholder="Add supplier note..." value={noteText} onChange={(e) => setNoteText(e.target.value)} /></div>
                <ErpButton type="submit" size="sm" roleVariant="save" icon="save">Add Note</ErpButton>
              </form>
              <div className="space-y-1.5">
                {(notesQ.data ?? []).map((n) => (
                  <div key={n.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
                    <div><div>{n.note}</div><div className="erp-fg-neutral">{n.createdBy} • {formatBusinessDate(n.createdAt)}</div></div>
                    <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => delNoteMut.mutate(n)}>Delete</ErpButton>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {tab360 === 'DOCUMENTS' ? (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <ErpInput type="file" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} />
                <ErpButton size="sm" roleVariant="create" icon="import" disabled={!docFile || uploadDocMut.isPending} onClick={() => uploadDocMut.mutate()}>Add Document</ErpButton>
              </div>
              <div className="space-y-1.5">
                {(docsQ.data ?? []).map((d) => (
                  <div key={d.id} className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div><strong>{d.fileName || `Document #${d.id}`}</strong><div className="erp-fg-neutral">{d.createdBy} • {formatBusinessDate(d.createdAt)}</div></div>
                    <ErpButton size="sm" roleVariant="view" icon="view" onClick={async () => {
                      const res = await fetchAuthenticatedBlob(`/api/support/documents/SUPPLIER/${supId}/attachments/${d.id}`, d.fileName || 'document');
                      window.open(res.blobUrl, '_blank', 'noopener');
                    }}>Preview</ErpButton>
                  </div>
                ))}
                {!(docsQ.data?.length) ? <div className="erp-fg-neutral">No supplier documents uploaded yet.</div> : null}
              </div>
            </div>
          ) : null}
        </div>
      </ModalFrame>
    </>
  );
}
