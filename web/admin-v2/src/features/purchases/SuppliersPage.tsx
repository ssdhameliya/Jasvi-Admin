import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import {
  ErpButton,
  ErpInput,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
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
import type { MasterPartyDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { RecordAuditDrawer } from '../shared/PartyAuditDrawer';
import { PartyDialogModal, normalizeAndValidatePhone } from '../shared/PartyDialogModal';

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

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidEmailList(raw: string): boolean {
  const items = raw.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
  return items.every((e) => EMAIL_RE.test(e));
}

function isValidPhoneList(raw: string): boolean {
  const items = raw.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
  return items.every((p) => {
    const digits = p.replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15;
  });
}

const EMPTY_CONTACT = {
  id: undefined as number | undefined,
  name: '',
  designation: '',
  department: '',
  mobile: '',
  email: '',
  primary: false,
  emailRecipient: true,
  whatsappRecipient: false,
  notes: '',
  rowVersion: 0,
};

export function SuppliersPage() {
  const [search, setSearch] = useState('');
  const [missingGstinOnly, setMissingGstinOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedRow, setSelectedRow] = useState<PartyRow | null>(null);

  const [partyModal, setPartyModal] = useState<{ mode: 'CREATE' | 'EDIT' | 'VIEW'; party: Partial<MasterPartyDto> | null } | null>(null);
  const [auditTarget, setAuditTarget] = useState<{ id: number; label: string } | null>(null);

  const [sup360, setSup360] = useState<PartyRow | null>(null);
  const [tab360, setTab360] = useState<'OVERVIEW' | 'CONTACTS' | 'PURCHASES' | 'PAYMENTS' | 'NOTES' | 'DOCUMENTS'>('OVERVIEW');
  const [contactForm, setContactForm] = useState(EMPTY_CONTACT);
  const [commPrefs, setCommPrefs] = useState<CommPrefsDto>({ autoCcBccEnabled: true, defaultCc: '', defaultBcc: '', defaultWhatsappCopy: '' });
  const [noteForm, setNoteForm] = useState<{ id?: number; note: string; rowVersion: number }>({ note: '', rowVersion: 0 });
  const [docFile, setDocFile] = useState<File | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { openDeepLink, consumeForView } = useDeepLink();
  const { hasPermission, allowedSubSection } = useAuth();

  const canCreate = hasPermission('SUPPLIERS.CREATE');
  const canEdit = hasPermission('SUPPLIERS.EDIT');
  const canDelete = hasPermission('SUPPLIERS.DELETE');
  const canExport = hasPermission('SUPPLIERS.EXPORT');
  const can360 = allowedSubSection('SUPPLIERS', '360');
  const canCreatePurchase = hasPermission('PURCHASE.CREATE');
  const canImport = hasPermission('IMPORT.SUPPLIERS');

  useEffect(() => {
    const target = consumeForView('suppliers');
    if (target?.reference) {
      setSearch(target.reference);
      setPage(1);
    }
  }, [consumeForView]);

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

  const toMasterParty = (r: PartyRow): Partial<MasterPartyDto> => ({
    id: r.id,
    partyType: 'SUPPLIER',
    partyCode: r.partyCode ?? '',
    name: r.name ?? '',
    contactPerson: r.contactPerson ?? '',
    phone: r.phone ?? '',
    email: r.email ?? '',
    gstin: r.gstin ?? '',
    address: r.address ?? '',
    openingBalance: Number(r.openingBalance ?? 0),
    active: r.active !== false,
    rowVersion: r.rowVersion ?? 0,
    enquiryOnly: false,
  });

  const fetchLatestParty = async (row: PartyRow): Promise<Partial<MasterPartyDto>> => {
    try {
      const list = (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=SUPPLIER')).data ?? [];
      const fresh = list.find((x) => x.id === row.id || (row.partyCode && x.partyCode === row.partyCode));
      return fresh ?? toMasterParty(row);
    } catch {
      return toMasterParty(row);
    }
  };

  const openPartyEdit = async (row: PartyRow) => {
    const fresh = await fetchLatestParty(row);
    setPartyModal({ mode: 'EDIT', party: fresh });
  };

  const openNewPurchaseFor = (row?: PartyRow | null) => {
    if (!canCreatePurchase) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You need PURCHASE.CREATE to create a purchase.' });
      return;
    }
    if (!row) {
      pushToast({ tone: 'warning', title: 'Select Supplier', body: 'Select an active supplier first to create a purchase.' });
      return;
    }
    if (row.active === false) {
      pushToast({ tone: 'warning', title: 'Inactive Supplier', body: `"${row.name}" is inactive and blocked from new purchases.` });
      return;
    }
    openDeepLink({ moduleKey: 'PURCHASE_EDITOR', reference: row.partyCode ?? '', recordId: row.id, source: 'Suppliers Master' });
  };

  const openSup360 = (row: PartyRow, tab: typeof tab360 = 'OVERVIEW') => {
    if (!can360) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You do not have access to Supplier 360°.' });
      return;
    }
    setTab360(tab);
    setSup360(row);
  };

  const toggleActiveMut = useMutation({
    mutationFn: async (row: PartyRow) => {
      const fresh = await fetchLatestParty(row);
      return apiRequest('/api/master/parties', {
        method: 'PUT',
        body: { ...fresh, partyType: 'SUPPLIER', active: row.active === false },
      });
    },
    onSuccess: (res, row) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Staged (HTTP 202)' : row.active === false ? 'Supplier Activated' : 'Supplier Deactivated',
      });
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'SUPPLIER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Status Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteMut = useMutation({
    mutationFn: async (row: PartyRow) => apiRequest(`/api/master/parties/${row.id}?rowVersion=${row.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Supplier Deleted' });
      setSelectedRow(null);
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'SUPPLIER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveCommPrefsMut = useMutation({
    mutationFn: async () => {
      if (!supId) return;
      if (commPrefs.defaultCc.trim() && !isValidEmailList(commPrefs.defaultCc)) throw new Error('Invalid email in Default CC.');
      if (commPrefs.defaultBcc.trim() && !isValidEmailList(commPrefs.defaultBcc)) throw new Error('Invalid email in Default BCC.');
      if (commPrefs.defaultWhatsappCopy.trim() && !isValidPhoneList(commPrefs.defaultWhatsappCopy)) throw new Error('Invalid phone in WhatsApp Copy Numbers.');
      return apiRequest(`/api/party-communication-prefs/${supId}`, { method: 'PUT', body: { ...commPrefs, partyId: supId } });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'CC / BCC Preferences Saved' });
      void qc.invalidateQueries({ queryKey: ['party-comm-prefs', supId] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveContactMut = useMutation({
    mutationFn: async () => {
      if (!supId || !contactForm.name.trim()) throw new Error('Contact name is required.');
      if (contactForm.email.trim() && !EMAIL_RE.test(contactForm.email.trim())) throw new Error('Invalid contact email.');
      if (contactForm.mobile.trim()) {
        const pe = normalizeAndValidatePhone(contactForm.mobile);
        if (pe.error) throw new Error(pe.error);
      }
      return apiRequest(`/api/supplier-360/${supId}/contacts`, {
        method: 'POST',
        body: { ...contactForm, id: contactForm.id ?? null, name: contactForm.name.trim() },
      });
    },
    onSuccess: () => {
      setContactForm(EMPTY_CONTACT);
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'contacts'] });
      pushToast({ tone: 'success', title: 'Contact Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Contact Failed', body: err instanceof Error ? err.message : 'Error' }),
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

  const saveNoteMut = useMutation({
    mutationFn: async () => {
      if (!supId || !noteForm.note.trim()) throw new Error('Note text is required.');
      return apiRequest(`/api/supplier-360/${supId}/notes`, {
        method: 'POST',
        body: { id: noteForm.id ?? null, note: noteForm.note.trim(), rowVersion: noteForm.rowVersion },
      });
    },
    onSuccess: () => {
      setNoteForm({ note: '', rowVersion: 0 });
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'notes'] });
      pushToast({ tone: 'success', title: 'Note Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Note Failed', body: err instanceof Error ? err.message : 'Error' }),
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

  // FIXED P0: Use POST /api/support/documents/SUPPLIER/{id}/attachments?rowVersion=-1 (matches Desktop SupportApiClient)
  const uploadDocMut = useMutation({
    mutationFn: async () => {
      if (!supId || !docFile) throw new Error('Select a file to upload.');
      return uploadBinary(`/api/support/documents/SUPPLIER/${supId}/attachments`, docFile, docFile.name, -1, undefined, 'POST');
    },
    onSuccess: () => {
      setDocFile(null);
      pushToast({ tone: 'success', title: 'Document Uploaded' });
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'documents'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Upload Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delDocMut = useMutation({
    mutationFn: async (attId: number) =>
      apiRequest(`/api/support/documents/SUPPLIER/${supId}/attachments/${attId}?rowVersion=-1`, { method: 'DELETE' }),
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Document Deleted' });
      void qc.invalidateQueries({ queryKey: ['supplier-360', supId, 'documents'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const all = useMemo(() => query.data ?? [], [query.data]);
  const filtered = useMemo(
    () =>
      all.filter((r) => {
        if (missingGstinOnly && !r.enquiryOnly && (r.gstin ?? '').trim()) return false;
        const q = search.trim().toLowerCase();
        return !q || `${r.partyCode ?? ''} ${r.name ?? ''} ${r.contactPerson ?? ''} ${r.email ?? ''} ${r.phone ?? ''} ${r.gstin ?? ''}`.toLowerCase().includes(q);
      }),
    [all, missingGstinOnly, search]
  );

  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  const kpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Suppliers', value: String(all.length), pill: 'All', pillTone: 'primary', icon: 'supplier', tone: 'primary', sublabel: 'Master records' },
    { id: 'act', label: 'Active', value: String(all.filter((x) => x.active !== false).length), pill: 'Live', pillTone: 'success', icon: 'approve', tone: 'success', sublabel: 'Currently active' },
    { id: 'gst', label: 'GST Registered', value: String(all.filter((x) => Boolean((x.gstin ?? '').trim())).length), pill: 'Tax', pillTone: 'orange', icon: 'tax', tone: 'orange', sublabel: 'GSTIN available' },
    { id: 'bal', label: 'Opening Balance', value: formatInr(all.reduce((s, x) => s + Number(x.openingBalance ?? 0), 0)), pill: 'Net', pillTone: 'purple', icon: 'wallet', tone: 'purple', sublabel: 'Combined opening balance' },
  ];

  const columns = useMemo<ColumnDef<PartyRow>[]>(
    () => [
      { accessorKey: 'partyCode', header: 'Supplier Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.partyCode}</span> },
      { accessorKey: 'name', header: 'Supplier Name', cell: ({ row }) => <span className="erp-fg-indigo font-semibold">{row.original.name}</span> },
      { accessorKey: 'contactPerson', header: 'Contact Person', cell: ({ row }) => row.original.contactPerson || '—' },
      { accessorKey: 'phone', header: 'Mobile', cell: ({ row }) => <span className="erp-fg-teal">{row.original.phone || '—'}</span> },
      { accessorKey: 'email', header: 'Email', cell: ({ row }) => <span className="erp-fg-primary">{row.original.email || '—'}</span> },
      { accessorKey: 'gstin', header: 'GSTIN', cell: ({ row }) => (row.original.gstin ?? '').trim() ? <span className="erp-mono erp-fg-purple">{row.original.gstin}</span> : <StatusBadge status={row.original.enquiryOnly ? 'ENQUIRY • NO GSTIN' : 'Missing GSTIN'} tone="warning" /> },
      { accessorKey: 'address', header: 'Address', cell: ({ row }) => row.original.address || '—' },
      { accessorKey: 'openingBalance', header: 'Opening Balance', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.openingBalance ?? 0)}</span>, meta: { align: 'right' } },
      { id: 'active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active === false ? 'INACTIVE' : 'ACTIVE'} tone={row.original.active === false ? 'neutral' : 'success'} />, meta: { align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'View Supplier', icon: 'view', onSelect: () => setPartyModal({ mode: 'VIEW', party: toMasterParty(r) }) },
            ...(can360 ? [{ id: 'txns', label: 'View Transactions', icon: 'ledger' as const, onSelect: () => openSup360(r, 'PURCHASES') }] : []),
            ...(can360 ? [{ id: '360', label: 'Supplier 360°', icon: 'supplier' as const, onSelect: () => openSup360(r, 'OVERVIEW') }] : []),
            ...(canCreatePurchase ? [{ id: 'newp', label: 'New Purchase', icon: 'purchase' as const, disabled: r.active === false, onSelect: () => openNewPurchaseFor(r) }] : []),
            ...(canEdit ? [{ id: 'edit', label: 'Edit Supplier', icon: 'edit' as const, onSelect: () => void openPartyEdit(r) }] : []),
            ...(canEdit ? [{
              id: 'toggle',
              label: r.active === false ? 'Mark Active' : 'Mark Inactive',
              icon: (r.active === false ? 'approve' : 'cancel') as 'approve' | 'cancel',
              onSelect: () =>
                setConfirmState({
                  title: r.active === false ? 'Activate Supplier' : 'Deactivate Supplier',
                  message: r.active === false
                    ? `Reactivate "${r.name}" for new purchase orders?`
                    : `Mark "${r.name}" inactive? History stays intact, and new purchases will be blocked.`,
                  onConfirm: () => toggleActiveMut.mutate(r),
                }),
            }] : []),
            { id: 'audit', label: 'Audit Trail', icon: 'audit', onSelect: () => setAuditTarget({ id: r.id, label: r.partyCode || r.name || 'SUPPLIER' }) },
            ...(canDelete ? [{
              id: 'del',
              label: 'Delete Supplier',
              icon: 'delete' as const,
              dividerBefore: true,
              onSelect: () =>
                setConfirmState({
                  title: 'Delete Supplier',
                  message: `Permanently delete "${r.name}"? Deletion is blocked by the server if linked transactions exist.`,
                  onConfirm: () => deleteMut.mutate(r),
                }),
            }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canDelete, can360, canCreatePurchase]
  );

  const exportSuppliers = (fmt: 'XLSX' | 'CSV' | 'PDF') => {
    if (!canExport) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You need SUPPLIERS.EXPORT to export.' });
      return;
    }
    const headers = ['party_code', 'name', 'contact_person', 'phone', 'email', 'gstin', 'address', 'opening_balance', 'is_active'];
    const mapped = all.map((r) => [r.partyCode, r.name, r.contactPerson, r.phone, r.email, r.gstin, r.address, Number(r.openingBalance ?? 0), Boolean(r.active !== false)]);
    if (fmt === 'XLSX') {
      triggerXlsxDownload('Supplier_Master.xlsx', 'Suppliers', headers, mapped);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'SUPPLIER', fileName: 'Supplier_Master.xlsx', status: 'COMPLETED' });
    } else if (fmt === 'CSV') {
      triggerCsvDownload('Supplier_Master.csv', headers, mapped);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'SUPPLIER', fileName: 'Supplier_Master.csv', status: 'COMPLETED' });
    } else {
      openPrintableRegisterPdf({
        title: 'Suppliers Master Directory',
        subtitle: `${all.length} supplier(s)`,
        headers: ['Code', 'Supplier Name', 'Contact', 'Phone', 'Email', 'GSTIN', 'Opening Balance', 'Status'],
        rows: all.map((r) => [r.partyCode ?? '', r.name ?? '', r.contactPerson ?? '', r.phone ?? '', r.email ?? '', r.gstin ?? '', formatInr(r.openingBalance ?? 0), r.active !== false ? 'Active' : 'Inactive']),
        moduleName: 'SUPPLIER',
      });
    }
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
            {canCreate ? (
              <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setPartyModal({ mode: 'CREATE', party: null })}>
                New Supplier
              </ErpButton>
            ) : null}
          </div>
        }
        toolbar={
          <div className="space-y-2.5">
            <KpiCardRow items={kpis} />
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex-1 min-w-56">
                <ErpInput
                  placeholder="Search code, supplier, phone, email or GSTIN..."
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                />
              </div>
              <ErpButton size="sm" roleVariant={missingGstinOnly ? 'warning' : 'ghost'} icon="filter" onClick={() => { setMissingGstinOnly((v) => !v); setPage(1); }}>
                Enquiry / Missing GSTIN
              </ErpButton>
              {can360 ? (
                <ErpButton size="sm" roleVariant="primary" icon="view" disabled={!selectedRow} onClick={() => { if (selectedRow) openSup360(selectedRow, 'OVERVIEW'); }}>
                  360° View
                </ErpButton>
              ) : null}
              {canCreatePurchase ? (
                <ErpButton size="sm" roleVariant="save" icon="purchase" onClick={() => openNewPurchaseFor(selectedRow)}>
                  New Purchase
                </ErpButton>
              ) : null}
              {canEdit ? (
                <ErpButton size="sm" roleVariant="secondary" icon="edit" disabled={!selectedRow} onClick={() => { if (selectedRow) void openPartyEdit(selectedRow); }}>
                  Edit
                </ErpButton>
              ) : null}
              {canDelete ? (
                <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={!selectedRow} onClick={() => { if (selectedRow) setConfirmState({ title: 'Delete Supplier', message: `Permanently delete "${selectedRow.name}"? Deletion is blocked if linked transactions exist.`, onConfirm: () => deleteMut.mutate(selectedRow) }); }}>
                  Delete
                </ErpButton>
              ) : null}
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
              {canImport ? (
                <ErpButton size="sm" roleVariant="secondary" icon="import" onClick={() => openDeepLink({ moduleKey: 'IMPORT', reference: 'suppliers', source: 'Suppliers Master' })}>
                  Import Excel
                </ErpButton>
              ) : null}
              {canExport ? <ExportMenu onExportExcel={() => exportSuppliers('XLSX')} onExportCsv={() => exportSuppliers('CSV')} onExportPdf={() => exportSuppliers('PDF')} /> : null}
            </div>
          </div>
        }
        content={
          <ErpDataTable
            data={paged}
            columns={columns}
            isLoading={query.isLoading}
            page={safePage}
            pageSize={pageSize}
            pageSizeOptions={[25, 50, 100, 200]}
            totalRows={filtered.length}
            onPageChange={setPage}
            onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }}
            unitLabel="suppliers"
            highlightedRowId={selectedRow?.id ?? null}
            onRowClick={(r) => {
              setSelectedRow(r);
              setPartyModal({ mode: 'VIEW', party: toMasterParty(r) });
            }}
            hideCsvButton
            onExportCsv={() => exportSuppliers('CSV')}
            emptyMessage="No suppliers found — add a supplier or update the current search."
          />
        }
      />

      <PartyDialogModal
        open={Boolean(partyModal)}
        partyType="SUPPLIER"
        initialMode={partyModal?.mode ?? 'CREATE'}
        party={partyModal?.party ?? null}
        canEdit={canEdit}
        onClose={() => setPartyModal(null)}
        onSaved={(saved) => {
          if (sup360 && saved.id && sup360.id === saved.id) {
            setSup360({ ...sup360, ...saved, id: saved.id });
            void qc.invalidateQueries({ queryKey: ['supplier-360', saved.id] });
          }
        }}
        onOpenAudit={(p) => { if (p.id) setAuditTarget({ id: p.id, label: p.partyCode || p.name }); }}
      />

      <RecordAuditDrawer
        open={Boolean(auditTarget)}
        entityType="SUPPLIER"
        entityId={auditTarget?.id}
        referenceLabel={auditTarget?.label}
        onClose={() => setAuditTarget(null)}
      />

      <ModalFrame open={Boolean(sup360)} size="workspace" title={`Supplier 360° — ${sup360?.name ?? ''}`} subtitle="Complete supplier profile, purchases, payables, payments, contacts, notes and documents" icon="view" onClose={() => setSup360(null)}>
        <div className="space-y-3 text-xs">
          {sup360 ? (
            <div className="erp-card p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <strong className="erp-fg-primary">Supplier Details</strong>
                  <StatusBadge status={sup360.active === false ? 'Inactive' : 'Active'} tone={sup360.active === false ? 'neutral' : 'success'} />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {canEdit ? <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => void openPartyEdit(sup360)}>Edit Supplier</ErpButton> : null}
                  {canCreatePurchase ? <ErpButton size="sm" roleVariant="save" icon="purchase" disabled={sup360.active === false} onClick={() => openNewPurchaseFor(sup360)}>New Purchase</ErpButton> : null}
                  <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void qc.invalidateQueries({ queryKey: ['supplier-360', supId] }); void qc.invalidateQueries({ queryKey: ['party-comm-prefs', supId] }); }}>Refresh</ErpButton>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div><span className="erp-fg-neutral">Supplier Code: </span><strong className="erp-mono">{sup360.partyCode || '—'}</strong></div>
                <div><span className="erp-fg-neutral">GSTIN: </span><strong className="erp-mono erp-fg-purple">{sup360.gstin || 'Unregistered'}</strong></div>
                <div><span className="erp-fg-neutral">Contact Person: </span><strong>{sup360.contactPerson || '—'}</strong></div>
                <div><span className="erp-fg-neutral">Mobile: </span><strong className="erp-fg-teal">{sup360.phone || '—'}</strong></div>
                <div><span className="erp-fg-neutral">Email: </span><strong className="erp-fg-primary">{sup360.email || '—'}</strong></div>
                <div><span className="erp-fg-neutral">Address: </span><strong>{sup360.address || '—'}</strong></div>
              </div>
            </div>
          ) : null}

          <KpiCardRow
            items={[
              { id: 'out', label: 'Outstanding Payable', value: formatInr(Number(s?.outstandingPayable ?? 0)), pill: 'Payable', pillTone: 'primary', icon: 'wallet', tone: 'primary' },
              { id: 'cnt', label: 'Purchase Documents', value: `${s?.purchaseCount ?? 0} purchases`, pill: 'Orders', pillTone: 'success', icon: 'purchase', tone: 'success' },
              { id: 'tot', label: 'Total Purchases', value: formatInr(Number(s?.totalPurchases ?? 0)), pill: 'Total', pillTone: 'purple', icon: 'amount', tone: 'purple' },
              { id: 'lp', label: 'Last Payment', value: formatInr(Number(s?.lastPaymentAmount ?? 0)), pill: 'Paid', pillTone: 'orange', icon: 'payment', tone: 'orange', sublabel: s?.lastPaymentDate ? formatBusinessDate(s.lastPaymentDate) : '—' },
            ]}
          />

          <div className="flex flex-wrap gap-2 border-b pb-2">
            {(['OVERVIEW', 'CONTACTS', 'PURCHASES', 'PAYMENTS', 'NOTES', 'DOCUMENTS'] as const).map((t) => (
              <ErpButton key={t} size="sm" roleVariant={tab360 === t ? 'primary' : 'ghost'} onClick={() => setTab360(t)}>
                {t.charAt(0) + t.slice(1).toLowerCase()}
              </ErpButton>
            ))}
          </div>

          {tab360 === 'OVERVIEW' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <strong>Recent Purchases</strong>
                <ErpDataTable
                  data={s?.recentPurchases ?? []}
                  columns={[
                    { accessorKey: 'invoiceNo', header: 'Purchase', cell: ({ row }) => <span className="erp-mono erp-fg-orange font-bold">{row.original.invoiceNo}</span> },
                    { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                    { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' },
                    { accessorKey: 'totalAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-orange">{formatInr(Number(row.original.totalAmount ?? 0))}</span>, meta: { align: 'right' } },
                    { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(Number(row.original.outstanding ?? 0))}</span>, meta: { align: 'right' } },
                  ]}
                  onRowClick={(p) => { setSup360(null); openDeepLink({ moduleKey: 'PURCHASE', reference: p.invoiceNo, source: 'Supplier 360' }); }}
                  emptyMessage="No recent purchases."
                />
              </div>
              <div className="space-y-1.5">
                <strong>Recent Payments</strong>
                <ErpDataTable
                  data={s?.recentPayments ?? []}
                  columns={[
                    { accessorKey: 'paymentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.paymentDate) },
                    { accessorKey: 'invoiceNo', header: 'Purchase', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{row.original.invoiceNo}</span> },
                    { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(Number(row.original.amount ?? 0))}</span>, meta: { align: 'right' } },
                    { accessorKey: 'paymentMode', header: 'Mode' },
                  ]}
                  onRowClick={(p) => { if (p.invoiceNo) { setSup360(null); openDeepLink({ moduleKey: 'PURCHASE', reference: p.invoiceNo, source: 'Supplier 360' }); } }}
                  emptyMessage="No recent payments."
                />
              </div>
            </div>
          ) : null}

          {tab360 === 'CONTACTS' ? (
            <div className="space-y-3">
              <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveCommPrefsMut.mutate(); }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ErpToggleSwitch
                    id="s360-auto-cc"
                    disabled={!canEdit}
                    checked={commPrefs.autoCcBccEnabled}
                    onChange={(next) => setCommPrefs((p) => ({ ...p, autoCcBccEnabled: next }))}
                    label="Auto-populate CC / BCC & WhatsApp Copy"
                  />
                  {canEdit ? <ErpButton type="submit" size="sm" roleVariant="save" icon="save">Save CC / BCC</ErpButton> : null}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <FormField label="Default Email CC" htmlFor="sup-cc"><ErpInput id="sup-cc" disabled={!canEdit} value={commPrefs.defaultCc} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultCc: e.target.value }))} /></FormField>
                  <FormField label="Default Email BCC" htmlFor="sup-bcc"><ErpInput id="sup-bcc" disabled={!canEdit} value={commPrefs.defaultBcc} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultBcc: e.target.value }))} /></FormField>
                  <FormField label="WhatsApp Copy Numbers" htmlFor="sup-wa"><ErpInput id="sup-wa" disabled={!canEdit} value={commPrefs.defaultWhatsappCopy} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultWhatsappCopy: e.target.value }))} /></FormField>
                </div>
              </form>

              {canEdit ? (
                <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveContactMut.mutate(); }}>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                    <ErpInput placeholder="Name*" value={contactForm.name} onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))} />
                    <ErpInput placeholder="Designation" value={contactForm.designation} onChange={(e) => setContactForm((p) => ({ ...p, designation: e.target.value }))} />
                    <ErpInput placeholder="Department" value={contactForm.department} onChange={(e) => setContactForm((p) => ({ ...p, department: e.target.value }))} />
                    <ErpInput placeholder="Mobile" value={contactForm.mobile} onChange={(e) => setContactForm((p) => ({ ...p, mobile: e.target.value }))} />
                    <ErpInput placeholder="Email" value={contactForm.email} onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))} />
                  </div>
                  <ErpInput placeholder="Notes" value={contactForm.notes} onChange={(e) => setContactForm((p) => ({ ...p, notes: e.target.value }))} />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-4">
                      <ErpToggleSwitch id="sc-pri" checked={contactForm.primary} onChange={(n) => setContactForm((p) => ({ ...p, primary: n }))} label="Primary" />
                      <ErpToggleSwitch id="sc-em" checked={contactForm.emailRecipient} onChange={(n) => setContactForm((p) => ({ ...p, emailRecipient: n }))} label="Auto-Email" />
                      <ErpToggleSwitch id="sc-wa" checked={contactForm.whatsappRecipient} onChange={(n) => setContactForm((p) => ({ ...p, whatsappRecipient: n }))} label="Auto-WhatsApp" />
                    </div>
                    <div className="flex gap-1.5">
                      {contactForm.id != null ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setContactForm(EMPTY_CONTACT)}>Cancel Edit</ErpButton> : null}
                      <ErpButton type="submit" size="sm" roleVariant="create" icon="create">{contactForm.id != null ? 'Update Contact' : 'Add Contact'}</ErpButton>
                    </div>
                  </div>
                </form>
              ) : null}

              <ErpDataTable
                data={contactsQ.data ?? []}
                columns={[
                  { accessorKey: 'name', header: 'Name' },
                  { accessorKey: 'designation', header: 'Designation', cell: ({ row }) => row.original.designation || '—' },
                  { accessorKey: 'department', header: 'Department', cell: ({ row }) => row.original.department || '—' },
                  { accessorKey: 'mobile', header: 'Mobile', cell: ({ row }) => row.original.mobile || '—' },
                  { accessorKey: 'email', header: 'Email', cell: ({ row }) => row.original.email || '—' },
                  { accessorKey: 'primary', header: 'Primary', cell: ({ row }) => row.original.primary ? <StatusBadge status="YES" tone="success" /> : <span className="erp-fg-neutral">—</span>, meta: { align: 'center' } },
                  { accessorKey: 'emailRecipient', header: 'Auto-Email', cell: ({ row }) => row.original.emailRecipient !== false ? <StatusBadge status="ON" tone="info" /> : <span className="erp-fg-neutral">OFF</span>, meta: { align: 'center' } },
                  { accessorKey: 'whatsappRecipient', header: 'Auto-WhatsApp', cell: ({ row }) => row.original.whatsappRecipient ? <StatusBadge status="ON" tone="success" /> : <span className="erp-fg-neutral">OFF</span>, meta: { align: 'center' } },
                  ...(canEdit
                    ? [{
                        id: 'actions',
                        header: 'Actions',
                        cell: ({ row }: { row: { original: Supplier360ContactRow } }) => {
                          const c = row.original;
                          return (
                            <ActionMenu items={[
                              { id: 'edit', label: 'Edit Contact', icon: 'edit', onSelect: () => setContactForm({ id: c.id, name: c.name ?? '', designation: c.designation ?? '', department: c.department ?? '', mobile: c.mobile ?? '', email: c.email ?? '', primary: Boolean(c.primary), emailRecipient: c.emailRecipient !== false, whatsappRecipient: Boolean(c.whatsappRecipient), notes: c.notes ?? '', rowVersion: c.rowVersion ?? 0 }) },
                              { id: 'del', label: 'Delete Contact', icon: 'delete', dividerBefore: true, onSelect: () => setConfirmState({ title: 'Delete Contact', message: `Delete contact "${c.name}"?`, onConfirm: () => delContactMut.mutate(c) }) },
                            ]} />
                          );
                        },
                        meta: { align: 'center' as const },
                      }]
                    : []),
                ]}
                emptyMessage="No supplier contacts found."
              />
            </div>
          ) : null}

          {tab360 === 'PURCHASES' ? (
            <ErpDataTable
              data={purchasesQ.data ?? []}
              columns={[
                { accessorKey: 'invoiceNo', header: 'Purchase No.', cell: ({ row }) => <span className="erp-mono erp-fg-orange font-bold">{row.original.invoiceNo}</span> },
                { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' },
                { accessorKey: 'totalAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono">{formatInr(Number(row.original.totalAmount ?? 0))}</span>, meta: { align: 'right' } },
                { accessorKey: 'paidAmount', header: 'Paid', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(Number(row.original.paidAmount ?? 0))}</span>, meta: { align: 'right' } },
                { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(Number(row.original.outstanding ?? 0))}</span>, meta: { align: 'right' } },
                { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.paymentStatus || row.original.documentStatus || 'PENDING'} />, meta: { align: 'center' } },
              ]}
              onRowClick={(p) => { setSup360(null); openDeepLink({ moduleKey: 'PURCHASE', reference: p.invoiceNo, source: 'Supplier 360' }); }}
              emptyMessage="No purchases found for this supplier."
            />
          ) : null}

          {tab360 === 'PAYMENTS' ? (
            <ErpDataTable
              data={paymentsQ.data ?? []}
              columns={[
                { accessorKey: 'paymentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.paymentDate) },
                { accessorKey: 'invoiceNo', header: 'Purchase', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.invoiceNo}</span> },
                { accessorKey: 'paymentMode', header: 'Mode' },
                { accessorKey: 'referenceNo', header: 'Reference', cell: ({ row }) => row.original.referenceNo || '—' },
                { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(Number(row.original.amount ?? 0))}</span>, meta: { align: 'right' } },
                { accessorKey: 'notes', header: 'Notes', cell: ({ row }) => row.original.notes || '—' },
              ]}
              onRowClick={(p) => { if (p.invoiceNo) { setSup360(null); openDeepLink({ moduleKey: 'PURCHASE', reference: p.invoiceNo, source: 'Supplier 360' }); } }}
              emptyMessage="No payments found for this supplier."
            />
          ) : null}

          {tab360 === 'NOTES' ? (
            <div className="space-y-3">
              {canEdit ? (
                <form className="space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveNoteMut.mutate(); }}>
                  <ErpTextarea rows={3} placeholder="Add supplier note..." value={noteForm.note} onChange={(e) => setNoteForm((p) => ({ ...p, note: e.target.value }))} />
                  <div className="flex justify-end gap-2">
                    {noteForm.id != null ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setNoteForm({ note: '', rowVersion: 0 })}>Cancel Edit</ErpButton> : null}
                    <ErpButton type="submit" size="sm" roleVariant="save" icon="save">{noteForm.id != null ? 'Update Note' : 'Add Note'}</ErpButton>
                  </div>
                </form>
              ) : null}
              <ErpDataTable
                data={notesQ.data ?? []}
                columns={[
                  { id: 'ts', header: 'Date / Time', cell: ({ row }) => formatBusinessDateTime((row.original as { updatedAt?: string }).updatedAt || row.original.createdAt) },
                  { id: 'usr', header: 'User', cell: ({ row }) => (row.original as { updatedBy?: string }).updatedBy || row.original.createdBy || '—' },
                  { accessorKey: 'note', header: 'Note' },
                  ...(canEdit
                    ? [{
                        id: 'actions',
                        header: 'Actions',
                        cell: ({ row }: { row: { original: Supplier360NoteRow } }) => {
                          const n = row.original;
                          return (
                            <ActionMenu items={[
                              { id: 'edit', label: 'Edit Note', icon: 'edit', onSelect: () => setNoteForm({ id: n.id, note: n.note ?? '', rowVersion: n.rowVersion ?? 0 }) },
                              { id: 'del', label: 'Delete Note', icon: 'delete', dividerBefore: true, onSelect: () => setConfirmState({ title: 'Delete Note', message: 'Delete this supplier note?', onConfirm: () => delNoteMut.mutate(n) }) },
                            ]} />
                          );
                        },
                        meta: { align: 'center' as const },
                      }]
                    : []),
                ]}
                emptyMessage="No supplier notes yet."
              />
            </div>
          ) : null}

          {tab360 === 'DOCUMENTS' ? (
            <div className="space-y-3">
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-2">
                  <ErpInput type="file" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} />
                  <ErpButton size="sm" roleVariant="create" icon="import" disabled={!docFile || uploadDocMut.isPending} onClick={() => uploadDocMut.mutate()}>Add Document</ErpButton>
                </div>
              ) : null}
              <ErpDataTable
                data={docsQ.data ?? []}
                columns={[
                  { accessorKey: 'fileName', header: 'Document', cell: ({ row }) => <strong>{row.original.fileName || `Document #${row.original.id}`}</strong> },
                  { accessorKey: 'createdAt', header: 'Uploaded', cell: ({ row }) => formatBusinessDateTime(row.original.createdAt) },
                  { accessorKey: 'createdBy', header: 'Uploaded By', cell: ({ row }) => row.original.createdBy || '—' },
                  {
                    id: 'actions',
                    header: 'Actions',
                    cell: ({ row }) => {
                      const d = row.original;
                      return (
                        <ActionMenu items={[
                          {
                            id: 'preview',
                            label: 'Preview',
                            icon: 'view',
                            onSelect: () => {
                              void (async () => {
                                try {
                                  const res = await fetchAuthenticatedBlob(`/api/support/documents/SUPPLIER/${supId}/attachments/${d.id}`, d.fileName || 'document');
                                  window.open(res.blobUrl, '_blank', 'noopener');
                                  window.setTimeout(() => URL.revokeObjectURL(res.blobUrl), 60_000);
                                } catch (err) {
                                  pushToast({ tone: 'danger', title: 'Preview Failed', body: err instanceof Error ? err.message : 'Error' });
                                }
                              })();
                            },
                          },
                          ...(canEdit ? [{ id: 'del', label: 'Delete Document', icon: 'delete' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Delete Document', message: `Delete "${d.fileName ?? d.id}"?`, onConfirm: () => delDocMut.mutate(d.id) }) }] : []),
                        ]} />
                      );
                    },
                    meta: { align: 'center' },
                  },
                ]}
                emptyMessage="No supplier documents uploaded yet."
              />
            </div>
          ) : null}
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(confirmState)} title={confirmState?.title ?? 'Confirm'} icon="warning" onClose={() => setConfirmState(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">{confirmState?.message}</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmState(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" onClick={() => { const fn = confirmState?.onConfirm; setConfirmState(null); fn?.(); }}>Confirm</ErpButton>
          </div>
        </div>
      </ModalFrame>
    </>
  );
}
