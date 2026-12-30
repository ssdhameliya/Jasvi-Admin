import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest, fetchAuthenticatedBlob, uploadBinary } from '../../core/api/httpClient';
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { useAuth } from '../../core/auth/permissions';
import type { MasterPartyDto } from '../../core/api/salesTypes';

interface C360Quotation { id: number; no: string; date?: string; valid?: string; salesperson?: string; amount?: number; status?: string; }
interface C360Invoice { id: number; invoiceNo: string; invoiceDate?: string; totalAmount?: number; paidAmount?: number; outstanding?: number; paymentStatus?: string; documentStatus?: string; warehouseName?: string; }
interface C360Payment { id: number; paymentDate?: string; referenceNo?: string; paymentMode?: string; amount?: number; invoiceNo?: string; notes?: string; }
interface C360Contact { id: number; name: string; designation?: string; department?: string; mobile?: string; email?: string; primary?: boolean; emailRecipient?: boolean; whatsappRecipient?: boolean; notes?: string; rowVersion: number; }
interface C360Note { id: number; note: string; createdBy?: string; createdAt?: string; rowVersion: number; }
interface C360CreditHealth { openingBalance?: number; unpaidInvoicesTotal?: number; netReceivable?: number; overdueCount?: number; overdueAmount?: number; creditLimit?: number; creditUsedPercent?: number; lastPaymentAmount?: number; lastPaymentDate?: string; }
interface C360PriceRule { id: number; itemCode: string; itemDescription?: string; minQty: number; specialRate: number; discountPercent: number; validFrom?: string; validTo?: string; notes?: string; active: boolean; rowVersion: number; }
interface C360Summary { outstandingReceivable?: number; openQuotationValue?: number; openQuotationCount?: number; totalSales?: number; lastPaymentAmount?: number; lastPaymentDate?: string; recentQuotations?: C360Quotation[]; recentInvoices?: C360Invoice[]; }
interface C360Attachment { id: number; fileName?: string; contentType?: string; fileSize?: number; uploadedAt?: string; uploadedBy?: string; }
interface CommPrefsDto { partyId?: number; autoCcBccEnabled: boolean; defaultCc: string; defaultBcc: string; defaultWhatsappCopy: string; }

type C360Tab = 'SUMMARY' | 'INVOICES' | 'QUOTATIONS' | 'PAYMENTS' | 'CONTACTS' | 'NOTES' | 'DOCUMENTS' | 'CREDIT_RULES';
type CustomerRow = Omit<MasterPartyDto, 'id'> & { id: number; realId?: number };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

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

function validatePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return 'Phone must contain 10 to 15 digits.';
  if (digits.length === 11 && /^[6-9]/.test(digits)) return 'Invalid 11-digit mobile number.';
  return null;
}

const EMPTY_PARTY: MasterPartyDto = {
  partyType: 'CUSTOMER',
  partyCode: '',
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  gstin: '',
  address: '',
  openingBalance: 0,
  active: true,
  rowVersion: 0,
  creditLimit: null,
  enquiryOnly: false,
};

const EMPTY_CONTACT = { id: undefined as number | undefined, name: '', designation: '', department: '', mobile: '', email: '', primary: false, emailRecipient: true, whatsappRecipient: true, notes: '', rowVersion: 0 };
const EMPTY_RULE = { id: undefined as number | undefined, itemCode: '', minQty: '1', specialRate: '0', discountPercent: '0', validFrom: '', validTo: '', notes: '', active: true, rowVersion: 0 };

export function CustomersPage() {
  const [search, setSearch] = useState('');
  const [editModal, setEditModal] = useState<MasterPartyDto | null>(null);
  const [skipGstin, setSkipGstin] = useState(false);
  const [customer360, setCustomer360] = useState<MasterPartyDto | null>(null);
  const [cTab, setCTab] = useState<C360Tab>('SUMMARY');

  const [contactForm, setContactForm] = useState(EMPTY_CONTACT);
  const [commPrefs, setCommPrefs] = useState<CommPrefsDto>({ autoCcBccEnabled: false, defaultCc: '', defaultBcc: '', defaultWhatsappCopy: '' });
  const [commPrefsHydratedFor, setCommPrefsHydratedFor] = useState<number | null>(null);
  const [noteForm, setNoteForm] = useState<{ id?: number; note: string; rowVersion: number }>({ note: '', rowVersion: 0 });
  const [ruleForm, setRuleForm] = useState(EMPTY_RULE);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('CUSTOMERS.CREATE');
  const canEdit = hasPermission('CUSTOMERS.EDIT');
  const canDelete = hasPermission('CUSTOMERS.DELETE');

  const query = useQuery({
    queryKey: ['master', 'parties', 'CUSTOMER'],
    queryFn: async ({ signal }) => (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=CUSTOMER', { signal })).data ?? [],
  });

  const openAddCustomer = async () => {
    setSkipGstin(false);
    try {
      const next = await apiRequest<{ value?: string }>('/api/master/parties/next-code?type=CUSTOMER');
      setEditModal({ ...EMPTY_PARTY, partyCode: next.data?.value ?? '' });
    } catch {
      setEditModal({ ...EMPTY_PARTY });
    }
  };

  const cId = customer360?.id;
  const summary360 = useQuery({ queryKey: ['c360', cId, 'summary'], enabled: Boolean(cId), queryFn: async ({ signal }) => (await apiRequest<C360Summary>(`/api/customer-360/${cId}/summary`, { signal })).data });
  const invoices360 = useQuery({ queryKey: ['c360', cId, 'invoices'], enabled: Boolean(cId) && cTab === 'INVOICES', queryFn: async ({ signal }) => (await apiRequest<C360Invoice[]>(`/api/customer-360/${cId}/invoices`, { signal })).data ?? [] });
  const quotes360 = useQuery({ queryKey: ['c360', cId, 'quotations'], enabled: Boolean(cId) && cTab === 'QUOTATIONS', queryFn: async ({ signal }) => (await apiRequest<C360Quotation[]>(`/api/customer-360/${cId}/quotations`, { signal })).data ?? [] });
  const payments360 = useQuery({ queryKey: ['c360', cId, 'payments'], enabled: Boolean(cId) && cTab === 'PAYMENTS', queryFn: async ({ signal }) => (await apiRequest<C360Payment[]>(`/api/customer-360/${cId}/payments`, { signal })).data ?? [] });
  const contacts360 = useQuery({ queryKey: ['c360', cId, 'contacts'], enabled: Boolean(cId) && cTab === 'CONTACTS', queryFn: async ({ signal }) => (await apiRequest<C360Contact[]>(`/api/customer-360/${cId}/contacts`, { signal })).data ?? [] });
  const notes360 = useQuery({ queryKey: ['c360', cId, 'notes'], enabled: Boolean(cId) && cTab === 'NOTES', queryFn: async ({ signal }) => (await apiRequest<C360Note[]>(`/api/customer-360/${cId}/notes`, { signal })).data ?? [] });
  const docs360 = useQuery({ queryKey: ['c360', cId, 'documents'], enabled: Boolean(cId) && cTab === 'DOCUMENTS', queryFn: async ({ signal }) => (await apiRequest<C360Attachment[]>(`/api/support/documents/CUSTOMER/${cId}/attachments`, { signal })).data ?? [] });
  const credit360 = useQuery({ queryKey: ['c360', cId, 'credit-health'], enabled: Boolean(cId) && (cTab === 'CREDIT_RULES' || cTab === 'SUMMARY'), queryFn: async ({ signal }) => (await apiRequest<C360CreditHealth>(`/api/customer-360/${cId}/credit-health`, { signal })).data });
  const rules360 = useQuery({ queryKey: ['c360', cId, 'price-rules'], enabled: Boolean(cId) && cTab === 'CREDIT_RULES', queryFn: async ({ signal }) => (await apiRequest<C360PriceRule[]>(`/api/customer-360/${cId}/price-rules`, { signal })).data ?? [] });

  const commPrefsQ = useQuery({
    queryKey: ['party-comm-prefs', cId],
    enabled: Boolean(cId) && cTab === 'CONTACTS',
    queryFn: async ({ signal }) => (await apiRequest<Partial<CommPrefsDto>>(`/api/party-communication-prefs/${cId}`, { signal })).data,
  });

  if (commPrefsQ.data && cId && commPrefsHydratedFor !== cId) {
    setCommPrefsHydratedFor(cId);
    setCommPrefs({
      partyId: cId,
      autoCcBccEnabled: Boolean(commPrefsQ.data.autoCcBccEnabled),
      defaultCc: commPrefsQ.data.defaultCc ?? '',
      defaultBcc: commPrefsQ.data.defaultBcc ?? '',
      defaultWhatsappCopy: commPrefsQ.data.defaultWhatsappCopy ?? '',
    });
  }

  const saveMut = useMutation({
    mutationFn: async (p: MasterPartyDto) => {
      if (!p.name.trim()) throw new Error('Customer name is required.');
      const phoneErr = validatePhone(p.phone ?? '');
      if (phoneErr) throw new Error(phoneErr);
      if (p.email?.trim() && !EMAIL_RE.test(p.email.trim())) throw new Error('Enter a valid email address.');
      if (!p.address?.trim()) throw new Error('Address is required.');
      if (p.creditLimit !== undefined && p.creditLimit !== null && Number(p.creditLimit) < 0) {
        throw new Error('Credit limit cannot be negative.');
      }
      const cleanGstin = (p.gstin ?? '').trim().toUpperCase();
      if (!skipGstin && !p.enquiryOnly) {
        if (!cleanGstin) throw new Error('GSTIN is required (or enable Skip GSTIN / Enquiry Only).');
        if (!GSTIN_RE.test(cleanGstin)) throw new Error('Enter a valid 15-character GSTIN.');
      } else if (cleanGstin && !GSTIN_RE.test(cleanGstin)) {
        throw new Error('Enter a valid 15-character GSTIN.');
      }
      const isEdit = p.id != null && p.id > 0;
      return apiRequest('/api/master/parties', {
        method: isEdit ? 'PUT' : 'POST',
        body: {
          id: isEdit ? p.id : null,
          partyType: 'CUSTOMER',
          partyCode: p.partyCode.trim(),
          name: p.name.trim(),
          contactPerson: p.contactPerson ?? '',
          phone: p.phone.trim(),
          email: p.email.trim(),
          gstin: cleanGstin,
          address: p.address.trim(),
          openingBalance: Number(p.openingBalance ?? 0),
          active: p.active ?? true,
          rowVersion: p.rowVersion ?? 0,
          creditLimit: p.creditLimit === undefined || p.creditLimit === null ? null : Number(p.creditLimit),
          enquiryOnly: Boolean(p.enquiryOnly),
        },
      });
    },
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Customer Saved', body: res.staged?.userMessage });
      setEditModal(null);
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'CUSTOMER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteMut = useMutation({
    mutationFn: async (row: MasterPartyDto) =>
      apiRequest(`/api/master/parties/${row.id}?rowVersion=${row.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Customer Deleted' });
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'CUSTOMER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveContactMut = useMutation({
    mutationFn: async () => {
      if (!contactForm.name.trim()) throw new Error('Contact name is required.');
      if (contactForm.email.trim() && !EMAIL_RE.test(contactForm.email.trim())) throw new Error('Invalid contact email.');
      if (contactForm.mobile.trim()) {
        const pe = validatePhone(contactForm.mobile);
        if (pe) throw new Error(pe);
      }
      const isEdit = contactForm.id != null;
      return apiRequest(`/api/customer-360/${cId}/contacts${isEdit ? `/${contactForm.id}` : ''}`, {
        method: isEdit ? 'PUT' : 'POST',
        body: { ...contactForm, name: contactForm.name.trim() },
      });
    },
    onSuccess: () => {
      setContactForm(EMPTY_CONTACT);
      void qc.invalidateQueries({ queryKey: ['c360', cId, 'contacts'] });
      pushToast({ tone: 'success', title: 'Contact Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Contact Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delContactMut = useMutation({
    mutationFn: async (c: C360Contact) => apiRequest(`/api/customer-360/${cId}/contacts/${c.id}?rowVersion=${c.rowVersion}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['c360', cId, 'contacts'] }),
  });

  const saveCommPrefsMut = useMutation({
    mutationFn: async () => {
      if (commPrefs.defaultCc.trim() && !isValidEmailList(commPrefs.defaultCc)) throw new Error('Invalid email in Default CC.');
      if (commPrefs.defaultBcc.trim() && !isValidEmailList(commPrefs.defaultBcc)) throw new Error('Invalid email in Default BCC.');
      if (commPrefs.defaultWhatsappCopy.trim() && !isValidPhoneList(commPrefs.defaultWhatsappCopy)) throw new Error('Invalid phone in Default WhatsApp Copy.');
      return apiRequest(`/api/party-communication-prefs/${cId}`, { method: 'PUT', body: { ...commPrefs, partyId: cId } });
    },
    onSuccess: () => pushToast({ tone: 'success', title: 'Communication Preferences Saved' }),
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveNoteMut = useMutation({
    mutationFn: async () => {
      if (!noteForm.note.trim()) throw new Error('Note text is required.');
      const isEdit = noteForm.id != null;
      return apiRequest(`/api/customer-360/${cId}/notes${isEdit ? `/${noteForm.id}` : ''}`, {
        method: isEdit ? 'PUT' : 'POST',
        body: { note: noteForm.note.trim(), rowVersion: noteForm.rowVersion },
      });
    },
    onSuccess: () => {
      setNoteForm({ note: '', rowVersion: 0 });
      void qc.invalidateQueries({ queryKey: ['c360', cId, 'notes'] });
      pushToast({ tone: 'success', title: 'Note Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Note Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delNoteMut = useMutation({
    mutationFn: async (n: C360Note) => apiRequest(`/api/customer-360/${cId}/notes/${n.id}?rowVersion=${n.rowVersion}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['c360', cId, 'notes'] }),
  });

  const uploadDocMut = useMutation({
    mutationFn: async () => {
      if (!docFile || !cId) throw new Error('Choose a file first.');
      return uploadBinary(`/api/support/documents/CUSTOMER/${cId}/attachments`, docFile, docFile.name);
    },
    onSuccess: () => {
      setDocFile(null);
      void qc.invalidateQueries({ queryKey: ['c360', cId, 'documents'] });
      pushToast({ tone: 'success', title: 'Document Uploaded' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Upload Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delDocMut = useMutation({
    mutationFn: async (attId: number) => apiRequest(`/api/support/documents/CUSTOMER/${cId}/attachments/${attId}`, { method: 'DELETE' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['c360', cId, 'documents'] });
      pushToast({ tone: 'success', title: 'Document Deleted' });
    },
  });

  const saveRuleMut = useMutation({
    mutationFn: async () => {
      if (!ruleForm.itemCode.trim()) throw new Error('Item code is required.');
      const minQty = Number(ruleForm.minQty);
      const specialRate = Number(ruleForm.specialRate);
      const disc = Number(ruleForm.discountPercent);
      if (!Number.isFinite(minQty) || minQty <= 0) throw new Error('Min Qty must be greater than 0.');
      if (!Number.isFinite(specialRate) || specialRate < 0) throw new Error('Special Rate cannot be negative.');
      if (!Number.isFinite(disc) || disc < 0 || disc > 100) throw new Error('Discount % must be between 0 and 100.');
      if (ruleForm.validFrom && ruleForm.validTo && ruleForm.validTo < ruleForm.validFrom) {
        throw new Error('Valid To cannot be before Valid From.');
      }
      const isEdit = ruleForm.id != null;
      return apiRequest(`/api/customer-360/${cId}/price-rules${isEdit ? `/${ruleForm.id}` : ''}`, {
        method: isEdit ? 'PUT' : 'POST',
        body: {
          itemCode: ruleForm.itemCode.trim(),
          minQty,
          specialRate,
          discountPercent: disc,
          validFrom: ruleForm.validFrom || null,
          validTo: ruleForm.validTo || null,
          notes: ruleForm.notes.trim(),
          active: ruleForm.active,
          rowVersion: ruleForm.rowVersion,
        },
      });
    },
    onSuccess: () => {
      setRuleForm(EMPTY_RULE);
      void qc.invalidateQueries({ queryKey: ['c360', cId, 'price-rules'] });
      pushToast({ tone: 'success', title: 'Price Rule Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Rule Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delRuleMut = useMutation({
    mutationFn: async (r: C360PriceRule) => apiRequest(`/api/customer-360/${cId}/price-rules/${r.id}?rowVersion=${r.rowVersion}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['c360', cId, 'price-rules'] }),
  });

  const filtered: CustomerRow[] = (query.data ?? [])
    .filter((r) => {
      const q = search.trim().toLowerCase();
      return !q || `${r.partyCode ?? ''} ${r.name ?? ''} ${r.contactPerson ?? ''} ${r.email ?? ''} ${r.phone ?? ''} ${r.gstin ?? ''}`.toLowerCase().includes(q);
    })
    .map((r, i) => ({ ...r, id: r.id ?? -(i + 1), realId: r.id }));

  const openC360 = (row: CustomerRow) => {
    setCTab('SUMMARY');
    setCommPrefsHydratedFor(null);
    setCustomer360({ ...row, id: row.realId });
  };

  const columns = useMemo<ColumnDef<CustomerRow>[]>(
    () => [
      { accessorKey: 'partyCode', header: 'Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.partyCode}</span>, meta: { widthPercent: 11 } },
      { accessorKey: 'name', header: 'Customer Name', meta: { widthPercent: 24 } },
      { accessorKey: 'contactPerson', header: 'Contact', meta: { widthPercent: 14 } },
      { accessorKey: 'phone', header: 'Phone', meta: { widthPercent: 12 } },
      { accessorKey: 'gstin', header: 'GSTIN', cell: ({ row }) => <span className="erp-mono">{row.original.gstin || '—'}</span>, meta: { widthPercent: 15 } },
      { accessorKey: 'active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active ? 'ACTIVE' : 'INACTIVE'} />, meta: { widthPercent: 9, align: 'center' } },
      {
        accessorKey: 'creditLimit',
        header: 'Credit Limit',
        cell: ({ row }) => <span className="erp-mono">{row.original.creditLimit != null ? formatInr(row.original.creditLimit) : '—'}</span>,
        meta: { widthPercent: 7, align: 'right' },
      },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => (
          <ActionMenu
            items={[
              { id: '360', label: 'Customer 360', icon: 'view', onSelect: () => openC360(row.original) },
              ...(canEdit ? [{ id: 'edit', label: 'Edit Customer', icon: 'edit' as const, onSelect: () => { setSkipGstin(!row.original.gstin); setEditModal({ ...EMPTY_PARTY, ...row.original, id: row.original.realId, partyType: 'CUSTOMER' }); } }] : []),
              ...(canDelete && row.original.realId != null ? [{ id: 'del', label: 'Delete', icon: 'delete' as const, dividerBefore: true, onSelect: () => setConfirmState({ title: 'Delete Customer', message: `Delete customer "${row.original.name}"?`, onConfirm: () => deleteMut.mutate({ ...row.original, id: row.original.realId }) }) }] : []),
            ]}
          />
        ),
        meta: { widthPercent: 8, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canDelete]
  );

  const s = summary360.data;
  const ch = credit360.data;
  const isEditingCustomer = editModal?.id != null && editModal.id > 0;

  return (
    <>
      <MasterCrudTemplate
        title="Customers & Customer 360"
        subtitle="Customer directory & 8-tab Customer 360 matching Jasvi-Desktop"
        icon="customer"
        actions={
          <div className="flex gap-2">
            {canCreate ? <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => void openAddCustomer()}>Add Customer</ErpButton> : null}
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        toolbar={<ErpInput placeholder="Search code, name, contact, phone, email, GSTIN..." value={search} onChange={(e) => setSearch(e.target.value)} />}
        content={<ErpDataTable data={filtered} columns={columns} onRowClick={openC360} emptyMessage={query.isLoading ? 'Loading customers...' : 'No customers found.'} />}
      />

      <ModalFrame open={Boolean(editModal)} size="lg" title={isEditingCustomer ? 'Edit Customer' : 'Add Customer'} icon="customer" onClose={() => setEditModal(null)}>
        {editModal ? (
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(editModal); }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <FormField label="Code" icon="tag" required htmlFor="cu-code"><ErpInput id="cu-code" value={editModal.partyCode} onChange={(e) => setEditModal((p) => (p ? { ...p, partyCode: e.target.value } : p))} /></FormField>
              <FormField label="Name" icon="customer" required htmlFor="cu-name"><ErpInput id="cu-name" value={editModal.name} onChange={(e) => setEditModal((p) => (p ? { ...p, name: e.target.value } : p))} /></FormField>
              <FormField label="Contact Person" icon="customer" htmlFor="cu-cp"><ErpInput id="cu-cp" value={editModal.contactPerson} onChange={(e) => setEditModal((p) => (p ? { ...p, contactPerson: e.target.value } : p))} /></FormField>
              <FormField label="Phone" icon="phone" required htmlFor="cu-ph"><ErpInput id="cu-ph" value={editModal.phone} onChange={(e) => setEditModal((p) => (p ? { ...p, phone: e.target.value } : p))} /></FormField>
              <FormField label="Email" icon="email" htmlFor="cu-em"><ErpInput id="cu-em" type="email" value={editModal.email} onChange={(e) => setEditModal((p) => (p ? { ...p, email: e.target.value } : p))} /></FormField>
              <FormField label="GSTIN" icon="company" required={!skipGstin && !editModal.enquiryOnly} htmlFor="cu-gst"><ErpInput id="cu-gst" value={editModal.gstin} onChange={(e) => setEditModal((p) => (p ? { ...p, gstin: e.target.value.toUpperCase() } : p))} /></FormField>
              <FormField label="Opening Balance (₹)" icon="wallet" htmlFor="cu-ob"><ErpInput id="cu-ob" type="number" step="0.01" disabled={isEditingCustomer} value={String(editModal.openingBalance ?? 0)} onChange={(e) => setEditModal((p) => (p ? { ...p, openingBalance: Number(e.target.value) || 0 } : p))} /></FormField>
              <FormField label="Credit Limit (₹)" icon="amount" htmlFor="cu-cl"><ErpInput id="cu-cl" type="number" step="0.01" min="0" value={editModal.creditLimit != null ? String(editModal.creditLimit) : ''} onChange={(e) => setEditModal((p) => (p ? { ...p, creditLimit: e.target.value ? Number(e.target.value) : null } : p))} /></FormField>
              <FormField label="Status" icon="approve" htmlFor="cu-st">
                <ErpSelect id="cu-st" value={editModal.active ? 'ACTIVE' : 'INACTIVE'} onChange={(e) => setEditModal((p) => (p ? { ...p, active: e.target.value === 'ACTIVE' } : p))}>
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </ErpSelect>
              </FormField>
            </div>
            <div className="flex flex-wrap gap-2">
              <ErpButton size="sm" roleVariant={skipGstin ? 'warning' : 'ghost'} onClick={() => setSkipGstin((v) => !v)}>
                {skipGstin ? 'Skip GSTIN: ON' : 'Skip GSTIN'}
              </ErpButton>
              <ErpButton size="sm" roleVariant={editModal.enquiryOnly ? 'warning' : 'ghost'} onClick={() => setEditModal((p) => (p ? { ...p, enquiryOnly: !p.enquiryOnly } : p))}>
                {editModal.enquiryOnly ? 'Enquiry Only: YES' : 'Enquiry Only: NO'}
              </ErpButton>
            </div>
            <FormField label="Address" icon="folder" required htmlFor="cu-addr"><ErpTextarea id="cu-addr" value={editModal.address} onChange={(e) => setEditModal((p) => (p ? { ...p, address: e.target.value } : p))} /></FormField>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setEditModal(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveMut.isPending}>Save Customer</ErpButton>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(customer360)} size="xl" title={`Customer 360 — ${customer360?.name ?? ''}`} subtitle={`${customer360?.partyCode ?? ''} • ${customer360?.gstin || 'Unregistered'}`} icon="view" onClose={() => setCustomer360(null)}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['SUMMARY', 'Summary'],
                  ['INVOICES', 'Invoices'],
                  ['QUOTATIONS', 'Quotations'],
                  ['PAYMENTS', 'Payments'],
                  ['CONTACTS', 'Contacts'],
                  ['NOTES', 'Notes'],
                  ['DOCUMENTS', 'Documents'],
                  ['CREDIT_RULES', 'Credit & Price Rules'],
                ] as const
              ).map(([k, lbl]) => (
                <ErpButton key={k} size="sm" roleVariant={cTab === k ? 'primary' : 'ghost'} onClick={() => setCTab(k)}>{lbl}</ErpButton>
              ))}
            </div>
            <div className="flex gap-1.5">
              {canEdit && customer360 ? <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => { setSkipGstin(!customer360.gstin); setEditModal({ ...EMPTY_PARTY, ...customer360, partyType: 'CUSTOMER' }); }}>Edit Customer</ErpButton> : null}
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['c360', cId] })}>Refresh</ErpButton>
            </div>
          </div>

          {cTab === 'SUMMARY' ? (
            summary360.isLoading ? <p className="text-xs erp-fg-neutral m-0">Loading summary...</p> : (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="erp-card p-3"><div className="erp-fg-neutral">Total Sales</div><div className="font-extrabold text-sm erp-mono erp-fg-success mt-1">{formatInr(s?.totalSales ?? 0)}</div></div>
                  <div className="erp-card p-3"><div className="erp-fg-neutral">Outstanding Receivable</div><div className="font-extrabold text-sm erp-mono erp-fg-danger mt-1">{formatInr(s?.outstandingReceivable ?? 0)}</div></div>
                  <div className="erp-card p-3"><div className="erp-fg-neutral">Open Quotations ({s?.openQuotationCount ?? 0})</div><div className="font-extrabold text-sm erp-mono erp-fg-indigo mt-1">{formatInr(s?.openQuotationValue ?? 0)}</div></div>
                  <div className="erp-card p-3"><div className="erp-fg-neutral">Last Payment ({formatBusinessDate(s?.lastPaymentDate)})</div><div className="font-extrabold text-sm erp-mono erp-fg-primary mt-1">{formatInr(s?.lastPaymentAmount ?? 0)}</div></div>
                </div>
                {ch ? (
                  <div className="erp-card p-3 flex flex-wrap gap-4">
                    <span>Overdue: <strong className="erp-mono erp-fg-danger">{formatInr(ch.overdueAmount ?? 0)} ({ch.overdueCount ?? 0})</strong></span>
                    <span>Credit Limit: <strong className="erp-mono">{formatInr(ch.creditLimit ?? 0)}</strong></span>
                    <span>Credit Used: <strong className="erp-mono erp-fg-warning">{Number(ch.creditUsedPercent ?? 0).toFixed(1)}%</strong></span>
                  </div>
                ) : null}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <strong>Recent Quotations ({s?.recentQuotations?.length ?? 0})</strong>
                    {(s?.recentQuotations ?? []).map((q) => (
                      <div key={q.id} className="erp-card p-2 flex justify-between gap-2">
                        <span><strong className="erp-mono erp-fg-indigo">{q.no}</strong> • {formatBusinessDate(q.date)}</span>
                        <span className="erp-mono">{formatInr(q.amount ?? 0)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-1.5">
                    <strong>Recent Invoices ({s?.recentInvoices?.length ?? 0})</strong>
                    {(s?.recentInvoices ?? []).map((inv) => (
                      <div key={inv.id} className="erp-card p-2 flex justify-between gap-2">
                        <span><strong className="erp-mono erp-fg-primary">{inv.invoiceNo}</strong> • {formatBusinessDate(inv.invoiceDate)}</span>
                        <span className="erp-mono">{formatInr(inv.totalAmount ?? 0)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )
          ) : null}

          {cTab === 'INVOICES' ? (
            <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs">
              {(invoices360.data ?? []).map((inv) => (
                <div key={inv.id} className="erp-card p-2.5 flex justify-between gap-2">
                  <div><strong className="erp-mono erp-fg-primary">{inv.invoiceNo}</strong> • {formatBusinessDate(inv.invoiceDate)} • {inv.warehouseName || '—'}</div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={inv.paymentStatus || inv.documentStatus || '—'} />
                    <strong className="erp-mono">{formatInr(inv.totalAmount ?? 0)}</strong>
                    <span className="erp-mono erp-fg-danger">Due {formatInr(inv.outstanding ?? 0)}</span>
                  </div>
                </div>
              ))}
              {(invoices360.data ?? []).length === 0 ? <p className="text-xs erp-fg-neutral m-0">No invoices.</p> : null}
            </div>
          ) : null}

          {cTab === 'QUOTATIONS' ? (
            <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs">
              {(quotes360.data ?? []).map((q) => (
                <div key={q.id} className="erp-card p-2.5 flex justify-between gap-2">
                  <div><strong className="erp-mono erp-fg-indigo">{q.no}</strong> • {formatBusinessDate(q.date)} • Valid: {formatBusinessDate(q.valid)}</div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={q.status ?? 'DRAFT'} />
                    <strong className="erp-mono">{formatInr(q.amount ?? 0)}</strong>
                  </div>
                </div>
              ))}
              {(quotes360.data ?? []).length === 0 ? <p className="text-xs erp-fg-neutral m-0">No quotations.</p> : null}
            </div>
          ) : null}

          {cTab === 'PAYMENTS' ? (
            <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs">
              {(payments360.data ?? []).map((p) => (
                <div key={p.id} className="erp-card p-2.5 flex justify-between gap-2">
                  <div><strong className="erp-mono erp-fg-primary">{p.referenceNo || `PAY-${p.id}`}</strong> • {formatBusinessDate(p.paymentDate)} • {p.invoiceNo || '—'} • {p.paymentMode}</div>
                  <strong className="erp-mono erp-fg-success">{formatInr(p.amount ?? 0)}</strong>
                </div>
              ))}
              {(payments360.data ?? []).length === 0 ? <p className="text-xs erp-fg-neutral m-0">No payments.</p> : null}
            </div>
          ) : null}

          {cTab === 'CONTACTS' ? (
            <div className="space-y-3 text-xs">
              {canEdit ? (
                <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveContactMut.mutate(); }}>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <ErpInput placeholder="Name*" value={contactForm.name} onChange={(e) => setContactForm((p) => ({ ...p, name: e.target.value }))} />
                    <ErpInput placeholder="Designation" value={contactForm.designation} onChange={(e) => setContactForm((p) => ({ ...p, designation: e.target.value }))} />
                    <ErpInput placeholder="Department" value={contactForm.department} onChange={(e) => setContactForm((p) => ({ ...p, department: e.target.value }))} />
                    <ErpInput placeholder="Mobile" value={contactForm.mobile} onChange={(e) => setContactForm((p) => ({ ...p, mobile: e.target.value }))} />
                    <ErpInput placeholder="Email" value={contactForm.email} onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))} />
                  </div>
                  <ErpInput placeholder="Notes" value={contactForm.notes} onChange={(e) => setContactForm((p) => ({ ...p, notes: e.target.value }))} />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      <ErpButton size="sm" roleVariant={contactForm.primary ? 'primary' : 'ghost'} onClick={() => setContactForm((p) => ({ ...p, primary: !p.primary, emailRecipient: !p.primary ? true : p.emailRecipient, whatsappRecipient: !p.primary ? true : p.whatsappRecipient }))}>Primary</ErpButton>
                      <ErpButton size="sm" roleVariant={contactForm.emailRecipient ? 'primary' : 'ghost'} onClick={() => setContactForm((p) => ({ ...p, emailRecipient: !p.emailRecipient }))}>Email Recipient</ErpButton>
                      <ErpButton size="sm" roleVariant={contactForm.whatsappRecipient ? 'primary' : 'ghost'} onClick={() => setContactForm((p) => ({ ...p, whatsappRecipient: !p.whatsappRecipient }))}>WhatsApp Recipient</ErpButton>
                    </div>
                    <div className="flex gap-1.5">
                      {contactForm.id != null ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setContactForm(EMPTY_CONTACT)}>Cancel Edit</ErpButton> : null}
                      <ErpButton type="submit" size="sm" roleVariant="save" icon="save">{contactForm.id != null ? 'Update Contact' : 'Add Contact'}</ErpButton>
                    </div>
                  </div>
                </form>
              ) : null}
              {(contacts360.data ?? []).map((c) => (
                <div key={c.id} className="erp-card p-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <strong>{c.name}</strong> {c.designation ? `(${c.designation})` : ''} {c.department ? `• ${c.department}` : ''} • {c.mobile || '—'} • {c.email || '—'}
                    {c.primary ? <span className="ml-1.5"><StatusBadge status="PRIMARY" tone="success" /></span> : null}
                  </div>
                  {canEdit ? (
                    <div className="flex gap-1.5">
                      <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => setContactForm({ id: c.id, name: c.name, designation: c.designation ?? '', department: c.department ?? '', mobile: c.mobile ?? '', email: c.email ?? '', primary: Boolean(c.primary), emailRecipient: c.emailRecipient !== false, whatsappRecipient: c.whatsappRecipient !== false, notes: c.notes ?? '', rowVersion: c.rowVersion })}>Edit</ErpButton>
                      <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setConfirmState({ title: 'Delete Contact', message: `Delete contact "${c.name}"?`, onConfirm: () => delContactMut.mutate(c) })}>Remove</ErpButton>
                    </div>
                  ) : null}
                </div>
              ))}
              <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveCommPrefsMut.mutate(); }}>
                <div className="flex items-center justify-between">
                  <strong>Communication Preferences</strong>
                  <ErpButton size="sm" roleVariant={commPrefs.autoCcBccEnabled ? 'primary' : 'ghost'} onClick={() => setCommPrefs((p) => ({ ...p, autoCcBccEnabled: !p.autoCcBccEnabled }))}>
                    {commPrefs.autoCcBccEnabled ? 'Auto CC/BCC: ON' : 'Auto CC/BCC: OFF'}
                  </ErpButton>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <ErpInput placeholder="Default CC emails (comma separated)" value={commPrefs.defaultCc} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultCc: e.target.value }))} />
                  <ErpInput placeholder="Default BCC emails (comma separated)" value={commPrefs.defaultBcc} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultBcc: e.target.value }))} />
                  <ErpInput placeholder="Default WhatsApp copy phones" value={commPrefs.defaultWhatsappCopy} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultWhatsappCopy: e.target.value }))} />
                </div>
                {canEdit ? <div className="flex justify-end"><ErpButton type="submit" size="sm" roleVariant="save" icon="save">Save Preferences</ErpButton></div> : null}
              </form>
            </div>
          ) : null}

          {cTab === 'NOTES' ? (
            <div className="space-y-3 text-xs">
              {canEdit ? (
                <form className="space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveNoteMut.mutate(); }}>
                  <ErpTextarea rows={3} placeholder="Add customer note..." value={noteForm.note} onChange={(e) => setNoteForm((p) => ({ ...p, note: e.target.value }))} />
                  <div className="flex justify-end gap-2">
                    {noteForm.id != null ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setNoteForm({ note: '', rowVersion: 0 })}>Cancel Edit</ErpButton> : null}
                    <ErpButton type="submit" size="sm" roleVariant="save" icon="save">{noteForm.id != null ? 'Update Note' : 'Add Note'}</ErpButton>
                  </div>
                </form>
              ) : null}
              {(notes360.data ?? []).map((n) => (
                <div key={n.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
                  <div><div>{n.note}</div><div className="erp-fg-neutral">{n.createdBy ?? '—'} • {formatBusinessDateTime(n.createdAt)}</div></div>
                  {canEdit ? (
                    <div className="flex gap-1.5">
                      <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => setNoteForm({ id: n.id, note: n.note, rowVersion: n.rowVersion })}>Edit</ErpButton>
                      <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setConfirmState({ title: 'Delete Note', message: 'Delete this customer note?', onConfirm: () => delNoteMut.mutate(n) })}>Delete</ErpButton>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}

          {cTab === 'DOCUMENTS' ? (
            <div className="space-y-3 text-xs">
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-2">
                  <ErpInput type="file" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} />
                  <ErpButton size="sm" roleVariant="save" icon="attachment" disabled={!docFile || uploadDocMut.isPending} onClick={() => uploadDocMut.mutate()}>Upload Document</ErpButton>
                </div>
              ) : null}
              {(docs360.data ?? []).map((d) => (
                <div key={d.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <strong>{d.fileName || `Document #${d.id}`}</strong>
                    <div className="erp-fg-neutral">{d.uploadedBy ?? '—'} • {formatBusinessDateTime(d.uploadedAt)}</div>
                  </div>
                  <div className="flex gap-1.5">
                    <ErpButton
                      size="sm"
                      roleVariant="secondary"
                      icon="view"
                      onClick={async () => {
                        try {
                          const blob = await fetchAuthenticatedBlob(`/api/support/documents/CUSTOMER/${cId}/attachments/${d.id}`, d.fileName || 'document');
                          window.open(blob.blobUrl, '_blank', 'noopener');
                        } catch (err) {
                          pushToast({ tone: 'danger', title: 'Preview Failed', body: err instanceof Error ? err.message : 'Error' });
                        }
                      }}
                    >
                      View
                    </ErpButton>
                    {canEdit ? <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setConfirmState({ title: 'Delete Document', message: `Delete "${d.fileName ?? d.id}"?`, onConfirm: () => delDocMut.mutate(d.id) })}>Delete</ErpButton> : null}
                  </div>
                </div>
              ))}
              {(docs360.data ?? []).length === 0 ? <p className="text-xs erp-fg-neutral m-0">No documents uploaded.</p> : null}
            </div>
          ) : null}

          {cTab === 'CREDIT_RULES' ? (
            <div className="space-y-3 text-xs">
              {ch ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="erp-card p-2.5"><div className="erp-fg-neutral">Opening</div><strong className="erp-mono">{formatInr(ch.openingBalance ?? 0)}</strong></div>
                  <div className="erp-card p-2.5"><div className="erp-fg-neutral">Unpaid Invoices</div><strong className="erp-mono erp-fg-danger">{formatInr(ch.unpaidInvoicesTotal ?? 0)}</strong></div>
                  <div className="erp-card p-2.5"><div className="erp-fg-neutral">Net Receivable</div><strong className="erp-mono erp-fg-warning">{formatInr(ch.netReceivable ?? 0)}</strong></div>
                  <div className="erp-card p-2.5"><div className="erp-fg-neutral">Credit Limit</div><strong className="erp-mono erp-fg-primary">{formatInr(ch.creditLimit ?? 0)}</strong></div>
                </div>
              ) : null}
              {canEdit ? (
                <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveRuleMut.mutate(); }}>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                    <ErpInput placeholder="Item Code*" value={ruleForm.itemCode} onChange={(e) => setRuleForm((p) => ({ ...p, itemCode: e.target.value }))} />
                    <ErpInput type="number" step="0.01" placeholder="Min Qty" value={ruleForm.minQty} onChange={(e) => setRuleForm((p) => ({ ...p, minQty: e.target.value }))} />
                    <ErpInput type="number" step="0.01" placeholder="Rate ₹" value={ruleForm.specialRate} onChange={(e) => setRuleForm((p) => ({ ...p, specialRate: e.target.value }))} />
                    <ErpInput type="number" step="0.01" placeholder="Disc %" value={ruleForm.discountPercent} onChange={(e) => setRuleForm((p) => ({ ...p, discountPercent: e.target.value }))} />
                    <ErpDatePicker value={ruleForm.validFrom} onChange={(v) => setRuleForm((p) => ({ ...p, validFrom: v }))} />
                    <ErpDatePicker value={ruleForm.validTo} onChange={(v) => setRuleForm((p) => ({ ...p, validTo: v }))} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ErpInput placeholder="Rule notes" value={ruleForm.notes} onChange={(e) => setRuleForm((p) => ({ ...p, notes: e.target.value }))} />
                    <div className="flex gap-1.5">
                      <ErpButton size="sm" roleVariant={ruleForm.active ? 'approve' : 'ghost'} onClick={() => setRuleForm((p) => ({ ...p, active: !p.active }))}>{ruleForm.active ? 'Active' : 'Inactive'}</ErpButton>
                      {ruleForm.id != null ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setRuleForm(EMPTY_RULE)}>Cancel Edit</ErpButton> : null}
                      <ErpButton type="submit" size="sm" roleVariant="save" icon="save">{ruleForm.id != null ? 'Update Rule' : 'Add Rule'}</ErpButton>
                    </div>
                  </div>
                </form>
              ) : null}
              {(rules360.data ?? []).map((r) => (
                <div key={r.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
                  <div>
                    <strong className="erp-mono erp-fg-primary">{r.itemCode}</strong> {r.itemDescription ?? ''} • Min {r.minQty} • Rate {formatInr(r.specialRate)} • Disc {r.discountPercent}% • {r.active ? 'Active' : 'Inactive'}
                  </div>
                  {canEdit ? (
                    <div className="flex gap-1.5">
                      <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => setRuleForm({ id: r.id, itemCode: r.itemCode, minQty: String(r.minQty), specialRate: String(r.specialRate), discountPercent: String(r.discountPercent), validFrom: r.validFrom ?? '', validTo: r.validTo ?? '', notes: r.notes ?? '', active: r.active, rowVersion: r.rowVersion })}>Edit</ErpButton>
                      <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => setConfirmState({ title: 'Delete Price Rule', message: `Remove price rule for ${r.itemCode}?`, onConfirm: () => delRuleMut.mutate(r) })}>Remove</ErpButton>
                    </div>
                  ) : null}
                </div>
              ))}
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
