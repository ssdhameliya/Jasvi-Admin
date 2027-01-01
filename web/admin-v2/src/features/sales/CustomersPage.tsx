import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import { ExportMenu } from '../../components/erp/ExportMenu';
import {
  ErpButton,
  ErpDatePicker,
  ErpInput,
  ErpSelect,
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
import type { MasterItemDto } from '../../core/api/inventoryTypes';
import type { MasterPartyDto } from '../../core/api/salesTypes';
import { useAuth } from '../../core/auth/permissions';
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { RecordAuditDrawer } from '../shared/PartyAuditDrawer';
import { PartyDialogModal, normalizeAndValidatePhone } from '../shared/PartyDialogModal';

interface C360Quotation { id: number; no: string; date?: string; valid?: string; salesperson?: string; amount?: number; status?: string; followUp?: string; }
interface C360Invoice { id: number; invoiceNo: string; invoiceDate?: string; totalAmount?: number; paidAmount?: number; outstanding?: number; paymentStatus?: string; documentStatus?: string; warehouseName?: string; }
interface C360Payment { id: number; paymentDate?: string; referenceNo?: string; paymentMode?: string; amount?: number; invoiceNo?: string; notes?: string; }
interface C360Contact { id: number; name: string; designation?: string; department?: string; mobile?: string; email?: string; primary?: boolean; emailRecipient?: boolean; whatsappRecipient?: boolean; notes?: string; rowVersion: number; }
interface C360Note { id: number; note: string; createdBy?: string; createdAt?: string; updatedBy?: string; updatedAt?: string; rowVersion: number; }
interface C360CreditHealth { openingBalance?: number; unpaidInvoicesTotal?: number; netReceivable?: number; overdueCount?: number; overdueAmount?: number; creditLimit?: number; creditUsedPercent?: number; lastPaymentAmount?: number; lastPaymentDate?: string; }
interface C360PriceRule { id: number; itemCode: string; itemDescription?: string; minQty: number; specialRate: number; discountPercent: number; validFrom?: string; validTo?: string; notes?: string; active: boolean; rowVersion: number; }
interface C360Summary { outstandingReceivable?: number; openQuotationValue?: number; openQuotationCount?: number; totalSales?: number; lastPaymentAmount?: number; lastPaymentDate?: string; recentQuotations?: C360Quotation[]; recentInvoices?: C360Invoice[]; }
interface C360Attachment { id: number; documentType?: string; documentId?: number; fileName?: string; createdAt?: string; createdBy?: string; }
interface CommPrefsDto { partyId?: number; autoCcBccEnabled: boolean; defaultCc: string; defaultBcc: string; defaultWhatsappCopy: string; }

type C360Tab = 'SUMMARY' | 'CONTACTS' | 'QUOTATIONS' | 'INVOICES' | 'PAYMENTS' | 'NOTES' | 'DOCUMENTS';
type CustomerRow = Omit<MasterPartyDto, 'id'> & { id: number; realId?: number };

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

const EMPTY_CONTACT = { id: undefined as number | undefined, name: '', designation: '', department: '', mobile: '', email: '', primary: false, emailRecipient: true, whatsappRecipient: true, notes: '', rowVersion: 0 };
const EMPTY_RULE = { id: undefined as number | undefined, itemCode: '', minQty: '1', specialRate: '0', discountPercent: '0', validFrom: '', validTo: '', notes: '', active: true, rowVersion: 0 };

export function CustomersPage() {
  const [search, setSearch] = useState('');
  const [enquiryOnlyFilter, setEnquiryOnlyFilter] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedRow, setSelectedRow] = useState<CustomerRow | null>(null);

  const [partyModal, setPartyModal] = useState<{ mode: 'CREATE' | 'EDIT' | 'VIEW'; party: Partial<MasterPartyDto> | null } | null>(null);
  const [auditTarget, setAuditTarget] = useState<{ id: number; label: string } | null>(null);

  const [customer360, setCustomer360] = useState<MasterPartyDto | null>(null);
  const [priceListOpen, setPriceListOpen] = useState(false);
  const [cTab, setCTab] = useState<C360Tab>('SUMMARY');

  const [contactForm, setContactForm] = useState(EMPTY_CONTACT);
  const [commPrefs, setCommPrefs] = useState<CommPrefsDto>({ autoCcBccEnabled: true, defaultCc: '', defaultBcc: '', defaultWhatsappCopy: '' });
  const [noteForm, setNoteForm] = useState<{ id?: number; note: string; rowVersion: number }>({ note: '', rowVersion: 0 });
  const [ruleForm, setRuleForm] = useState(EMPTY_RULE);
  const [docFile, setDocFile] = useState<File | null>(null);
  const [confirmState, setConfirmState] = useState<{ title: string; message: string; onConfirm: () => void } | null>(null);

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { openDeepLink, consumeForView } = useDeepLink();
  const { hasPermission, allowedSubSection } = useAuth();

  const canCreate = hasPermission('CUSTOMERS.CREATE');
  const canEdit = hasPermission('CUSTOMERS.EDIT');
  const canDelete = hasPermission('CUSTOMERS.DELETE');
  const canExport = hasPermission('CUSTOMERS.EXPORT');
  const can360 = allowedSubSection('CUSTOMERS', '360');
  const canCreateSale = hasPermission('SALES.CREATE');
  const canImport = hasPermission('IMPORT.CUSTOMERS');
  const canPriceRules = canEdit || hasPermission('ITEMS.EDIT') || hasPermission('SALES.EDIT');

  useEffect(() => {
    const target = consumeForView('customers');
    if (target?.reference) {
      setSearch(target.reference);
      setPage(1);
    }
  }, [consumeForView]);

  const query = useQuery({
    queryKey: ['master', 'parties', 'CUSTOMER'],
    queryFn: async ({ signal }) => (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=CUSTOMER', { signal })).data ?? [],
  });

  const itemsLookupQ = useQuery({
    queryKey: ['master', 'items', 'price-picker'],
    enabled: priceListOpen,
    queryFn: async ({ signal }) => (await apiRequest<MasterItemDto[]>('/api/master/items', { signal })).data ?? [],
  });

  const cId = customer360?.id;
  const summary360 = useQuery({ queryKey: ['c360', cId, 'summary'], enabled: Boolean(cId), queryFn: async ({ signal }) => (await apiRequest<C360Summary>(`/api/customer-360/${cId}/summary`, { signal })).data });
  const invoices360 = useQuery({ queryKey: ['c360', cId, 'invoices'], enabled: Boolean(cId) && cTab === 'INVOICES', queryFn: async ({ signal }) => (await apiRequest<C360Invoice[]>(`/api/customer-360/${cId}/invoices`, { signal })).data ?? [] });
  const quotes360 = useQuery({ queryKey: ['c360', cId, 'quotations'], enabled: Boolean(cId) && cTab === 'QUOTATIONS', queryFn: async ({ signal }) => (await apiRequest<C360Quotation[]>(`/api/customer-360/${cId}/quotations`, { signal })).data ?? [] });
  const payments360 = useQuery({ queryKey: ['c360', cId, 'payments'], enabled: Boolean(cId) && cTab === 'PAYMENTS', queryFn: async ({ signal }) => (await apiRequest<C360Payment[]>(`/api/customer-360/${cId}/payments`, { signal })).data ?? [] });
  const contacts360 = useQuery({ queryKey: ['c360', cId, 'contacts'], enabled: Boolean(cId) && cTab === 'CONTACTS', queryFn: async ({ signal }) => (await apiRequest<C360Contact[]>(`/api/customer-360/${cId}/contacts`, { signal })).data ?? [] });
  const notes360 = useQuery({ queryKey: ['c360', cId, 'notes'], enabled: Boolean(cId) && cTab === 'NOTES', queryFn: async ({ signal }) => (await apiRequest<C360Note[]>(`/api/customer-360/${cId}/notes`, { signal })).data ?? [] });
  const docs360 = useQuery({ queryKey: ['c360', cId, 'documents'], enabled: Boolean(cId) && cTab === 'DOCUMENTS', queryFn: async ({ signal }) => (await apiRequest<C360Attachment[]>(`/api/support/documents/CUSTOMER/${cId}/attachments`, { signal })).data ?? [] });
  const credit360 = useQuery({ queryKey: ['c360', cId, 'credit-health'], enabled: Boolean(cId) && (cTab === 'SUMMARY' || priceListOpen), queryFn: async ({ signal }) => (await apiRequest<C360CreditHealth>(`/api/customer-360/${cId}/credit-health`, { signal })).data });
  const rules360 = useQuery({ queryKey: ['c360', cId, 'price-rules'], enabled: Boolean(cId) && priceListOpen, queryFn: async ({ signal }) => (await apiRequest<C360PriceRule[]>(`/api/customer-360/${cId}/price-rules`, { signal })).data ?? [] });

  const commPrefsQ = useQuery({
    queryKey: ['party-comm-prefs', cId],
    enabled: Boolean(cId) && cTab === 'CONTACTS',
    queryFn: async ({ signal }) => (await apiRequest<Partial<CommPrefsDto>>(`/api/party-communication-prefs/${cId}`, { signal })).data,
  });

  useEffect(() => {
    if (!cId || !commPrefsQ.data) return;
    setCommPrefs({
      partyId: cId,
      autoCcBccEnabled: commPrefsQ.data.autoCcBccEnabled !== false,
      defaultCc: commPrefsQ.data.defaultCc ?? '',
      defaultBcc: commPrefsQ.data.defaultBcc ?? '',
      defaultWhatsappCopy: commPrefsQ.data.defaultWhatsappCopy ?? '',
    });
  }, [cId, commPrefsQ.data]);

  const fetchLatestParty = async (row: Partial<MasterPartyDto>): Promise<Partial<MasterPartyDto>> => {
    try {
      const list = (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=CUSTOMER')).data ?? [];
      const fresh = list.find((x) => (row.id != null && x.id === row.id) || (row.partyCode && x.partyCode === row.partyCode));
      return fresh ?? row;
    } catch {
      return row;
    }
  };

  const openPartyEdit = async (row: Partial<MasterPartyDto>) => {
    const fresh = await fetchLatestParty(row);
    setPartyModal({ mode: 'EDIT', party: fresh });
  };

  const openNewSaleFor = (row?: Partial<MasterPartyDto> | null) => {
    if (!canCreateSale) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You need SALES.CREATE to create a sale invoice.' });
      return;
    }
    if (!row) {
      pushToast({ tone: 'warning', title: 'Select Customer', body: 'Select an active customer first to create a sale invoice.' });
      return;
    }
    if (row.active === false) {
      pushToast({ tone: 'warning', title: 'Inactive Customer', body: `"${row.name}" is inactive and blocked from new sales.` });
      return;
    }
    openDeepLink({ moduleKey: 'SALE_EDITOR', reference: row.partyCode ?? '', recordId: row.id ?? null, source: 'Customers Master' });
  };

  const openC360 = (row: Partial<MasterPartyDto>, tab: C360Tab = 'SUMMARY') => {
    if (!can360) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You do not have access to Customer 360°.' });
      return;
    }
    const id = (row as CustomerRow).realId ?? row.id;
    setCTab(tab);
    setCustomer360({
      partyType: 'CUSTOMER',
      partyCode: row.partyCode ?? '',
      name: row.name ?? '',
      contactPerson: row.contactPerson ?? '',
      phone: row.phone ?? '',
      email: row.email ?? '',
      gstin: row.gstin ?? '',
      address: row.address ?? '',
      openingBalance: Number(row.openingBalance ?? 0),
      active: row.active !== false,
      rowVersion: row.rowVersion ?? 0,
      creditLimit: row.creditLimit ?? null,
      enquiryOnly: Boolean(row.enquiryOnly),
      id,
    });
  };

  const toggleActiveMut = useMutation({
    mutationFn: async (row: MasterPartyDto) => {
      const fresh = await fetchLatestParty(row);
      return apiRequest('/api/master/parties', {
        method: 'PUT',
        body: { ...fresh, partyType: 'CUSTOMER', active: row.active === false },
      });
    },
    onSuccess: (res, row) => {
      pushToast({
        tone: res.staged ? 'warning' : 'success',
        title: res.staged ? 'Staged (HTTP 202)' : row.active === false ? 'Customer Activated' : 'Customer Deactivated',
      });
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'CUSTOMER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Status Update Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const deleteMut = useMutation({
    mutationFn: async (row: MasterPartyDto) =>
      apiRequest(`/api/master/parties/${row.id}?rowVersion=${row.rowVersion ?? 0}`, { method: 'DELETE' }),
    onSuccess: (res) => {
      pushToast({ tone: res.staged ? 'warning' : 'success', title: res.staged ? 'Staged (HTTP 202)' : 'Customer Deleted' });
      setSelectedRow(null);
      void qc.invalidateQueries({ queryKey: ['master', 'parties', 'CUSTOMER'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Delete Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveContactMut = useMutation({
    mutationFn: async () => {
      if (!contactForm.name.trim()) throw new Error('Contact name is required.');
      if (contactForm.email.trim() && !EMAIL_RE.test(contactForm.email.trim())) throw new Error('Invalid contact email.');
      if (contactForm.mobile.trim()) {
        const pe = normalizeAndValidatePhone(contactForm.mobile);
        if (pe.error) throw new Error(pe.error);
      }
      return apiRequest(`/api/customer-360/${cId}/contacts`, {
        method: 'POST',
        body: { ...contactForm, id: contactForm.id ?? null, name: contactForm.name.trim() },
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
      return apiRequest(`/api/customer-360/${cId}/notes`, {
        method: 'POST',
        body: { id: noteForm.id ?? null, note: noteForm.note.trim(), rowVersion: noteForm.rowVersion },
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
      return uploadBinary(`/api/support/documents/CUSTOMER/${cId}/attachments`, docFile, docFile.name, -1, undefined, 'POST');
    },
    onSuccess: () => {
      setDocFile(null);
      void qc.invalidateQueries({ queryKey: ['c360', cId, 'documents'] });
      pushToast({ tone: 'success', title: 'Document Uploaded' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Upload Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delDocMut = useMutation({
    mutationFn: async (attId: number) => apiRequest(`/api/support/documents/CUSTOMER/${cId}/attachments/${attId}?rowVersion=-1`, { method: 'DELETE' }),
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
      return apiRequest(`/api/customer-360/${cId}/price-rules`, {
        method: 'POST',
        body: {
          id: ruleForm.id ?? null,
          itemCode: ruleForm.itemCode.trim(),
          minQty,
          specialRate,
          discountPercent: disc,
          validFrom: ruleForm.validFrom || '',
          validTo: ruleForm.validTo || '',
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

  const allCustomers = useMemo(() => query.data ?? [], [query.data]);
  const filtered: CustomerRow[] = useMemo(
    () =>
      allCustomers
        .filter((r) => {
          if (enquiryOnlyFilter && !r.enquiryOnly && (r.gstin ?? '').trim()) return false;
          const q = search.trim().toLowerCase();
          return !q || `${r.partyCode ?? ''} ${r.name ?? ''} ${r.contactPerson ?? ''} ${r.email ?? ''} ${r.phone ?? ''} ${r.gstin ?? ''}`.toLowerCase().includes(q);
        })
        .map((r, i) => ({ ...r, id: r.id ?? -(i + 1), realId: r.id })),
    [allCustomers, enquiryOnlyFilter, search]
  );

  const safePage = Math.min(page, Math.max(1, Math.ceil(filtered.length / pageSize)));
  const paged = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  const missingGstCount = allCustomers.filter((c) => !(c.gstin ?? '').trim()).length;
  const enquiryCount = allCustomers.filter((c) => c.enquiryOnly).length;
  const masterKpis: KpiCardItem[] = [
    { id: 'tot', label: 'Total Customers', value: String(allCustomers.length), pill: 'All', pillTone: 'primary', icon: 'customer', tone: 'primary', sublabel: 'Master records' },
    { id: 'act', label: 'Active', value: String(allCustomers.filter((c) => c.active !== false).length), pill: 'Live', pillTone: 'success', icon: 'approve', tone: 'success', sublabel: 'Currently active' },
    { id: 'gst', label: 'GST Registered', value: String(allCustomers.filter((c) => Boolean((c.gstin ?? '').trim())).length), pill: 'Tax', pillTone: 'orange', icon: 'tax', tone: 'orange', sublabel: missingGstCount === 0 ? 'All GSTIN verified' : `${missingGstCount} missing GSTIN (${enquiryCount} enquiry)` },
    { id: 'ob', label: 'Opening Balance', value: formatInr(allCustomers.reduce((s, c) => s + Number(c.openingBalance ?? 0), 0)), pill: 'Net', pillTone: 'purple', icon: 'wallet', tone: 'purple', sublabel: 'Combined opening balance' },
  ];

  const columns = useMemo<ColumnDef<CustomerRow>[]>(
    () => [
      { accessorKey: 'partyCode', header: 'Customer Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.partyCode}</span>, meta: { widthPercent: 10 } },
      { accessorKey: 'name', header: 'Customer Name', cell: ({ row }) => <span className="erp-fg-indigo font-semibold">{row.original.name}</span>, meta: { widthPercent: 17 } },
      { accessorKey: 'contactPerson', header: 'Contact Person', cell: ({ row }) => row.original.contactPerson || '—', meta: { widthPercent: 11 } },
      { accessorKey: 'phone', header: 'Mobile', cell: ({ row }) => <span className="erp-fg-teal">{row.original.phone || '—'}</span>, meta: { widthPercent: 10 } },
      { accessorKey: 'email', header: 'Email', cell: ({ row }) => <span className="erp-fg-primary">{row.original.email || '—'}</span>, meta: { widthPercent: 13 } },
      { accessorKey: 'gstin', header: 'GSTIN', cell: ({ row }) => (row.original.gstin ?? '').trim() ? <span className="erp-mono erp-fg-purple">{row.original.gstin}</span> : <StatusBadge status={row.original.enquiryOnly ? 'ENQUIRY • NO GSTIN' : 'Missing GSTIN'} tone="warning" />, meta: { widthPercent: 12 } },
      { accessorKey: 'address', header: 'Address', cell: ({ row }) => row.original.address || '—', meta: { widthPercent: 11 } },
      { accessorKey: 'openingBalance', header: 'Opening Balance', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.openingBalance ?? 0)}</span>, meta: { widthPercent: 7, align: 'right' } },
      { accessorKey: 'active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active === false ? 'INACTIVE' : 'ACTIVE'} tone={row.original.active === false ? 'neutral' : 'success'} />, meta: { widthPercent: 5, align: 'center' } },
      {
        id: 'actions',
        header: 'Actions',
        cell: ({ row }) => {
          const r = row.original;
          const items: ActionMenuItem[] = [
            { id: 'view', label: 'View Customer', icon: 'view', onSelect: () => setPartyModal({ mode: 'VIEW', party: { ...r, id: r.realId } }) },
            ...(can360 ? [{ id: 'txns', label: 'View Transactions', icon: 'ledger' as const, onSelect: () => openC360(r, 'INVOICES') }] : []),
            ...(can360 ? [{ id: '360', label: 'Customer 360°', icon: 'customer' as const, onSelect: () => openC360(r, 'SUMMARY') }] : []),
            ...(canCreateSale ? [{ id: 'sale', label: 'New Sale', icon: 'sales' as const, disabled: r.active === false, onSelect: () => openNewSaleFor(r) }] : []),
            ...(canEdit ? [{ id: 'edit', label: 'Edit Customer', icon: 'edit' as const, onSelect: () => void openPartyEdit({ ...r, id: r.realId }) }] : []),
            ...(canEdit && r.realId != null ? [{
              id: 'toggle',
              label: r.active === false ? 'Mark Active' : 'Mark Inactive',
              icon: (r.active === false ? 'approve' : 'cancel') as 'approve' | 'cancel',
              onSelect: () =>
                setConfirmState({
                  title: r.active === false ? 'Activate Customer' : 'Deactivate Customer',
                  message: r.active === false
                    ? `Reactivate "${r.name}" so it can be used in new transactions?`
                    : `Mark "${r.name}" inactive? History stays intact, and new transactions will be blocked.`,
                  onConfirm: () => toggleActiveMut.mutate({ ...r, id: r.realId, partyType: 'CUSTOMER' }),
                }),
            }] : []),
            ...(r.realId != null ? [{ id: 'audit', label: 'Audit Trail', icon: 'audit' as const, onSelect: () => setAuditTarget({ id: r.realId as number, label: r.partyCode || r.name }) }] : []),
            ...(canDelete && r.realId != null ? [{
              id: 'del',
              label: 'Delete Customer',
              icon: 'delete' as const,
              dividerBefore: true,
              onSelect: () =>
                setConfirmState({
                  title: 'Delete Customer',
                  message: `Permanently delete "${r.name}"? Deletion is blocked by the server if linked transactions exist.`,
                  onConfirm: () => deleteMut.mutate({ ...r, id: r.realId, partyType: 'CUSTOMER' }),
                }),
            }] : []),
          ];
          return <ActionMenu items={items} />;
        },
        meta: { widthPercent: 4, align: 'center' },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, canDelete, can360, canCreateSale]
  );

  const exportCustomers = (fmt: 'XLSX' | 'CSV' | 'PDF') => {
    if (!canExport) {
      pushToast({ tone: 'warning', title: 'Permission Required', body: 'You need CUSTOMERS.EXPORT to export.' });
      return;
    }
    const headers = ['party_code', 'name', 'contact_person', 'phone', 'email', 'gstin', 'address', 'opening_balance', 'is_active'];
    const mapped = allCustomers.map((r) => [r.partyCode, r.name, r.contactPerson, r.phone, r.email, r.gstin, r.address, Number(r.openingBalance ?? 0), Boolean(r.active !== false)]);
    if (fmt === 'XLSX') {
      triggerXlsxDownload('Customer_Master.xlsx', 'Customers', headers, mapped);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'CUSTOMER', fileName: 'Customer_Master.xlsx', status: 'COMPLETED' });
    } else if (fmt === 'CSV') {
      triggerCsvDownload('Customer_Master.csv', headers, mapped);
      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'CUSTOMER', fileName: 'Customer_Master.csv', status: 'COMPLETED' });
    } else {
      openPrintableRegisterPdf({
        title: 'Customers Master Directory',
        subtitle: `${allCustomers.length} customer(s)`,
        headers: ['Code', 'Customer Name', 'Contact', 'Phone', 'Email', 'GSTIN', 'Opening Balance', 'Status'],
        rows: allCustomers.map((r) => [r.partyCode ?? '', r.name ?? '', r.contactPerson ?? '', r.phone ?? '', r.email ?? '', r.gstin ?? '', formatInr(r.openingBalance ?? 0), r.active !== false ? 'Active' : 'Inactive']),
        moduleName: 'CUSTOMER',
      });
    }
  };

  const s = summary360.data;
  const ch = credit360.data;

  return (
    <>
      <MasterCrudTemplate
        title="Customers Master"
        subtitle="Manage customer contacts, tax details and opening balances"
        icon="customer"
        actions={
          <div className="flex gap-2">
            {canCreate ? (
              <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => setPartyModal({ mode: 'CREATE', party: null })}>
                New Customer
              </ErpButton>
            ) : null}
          </div>
        }
        toolbar={
          <div className="space-y-3">
            <KpiCardRow items={masterKpis} />
            <div className="flex flex-wrap gap-2 items-center">
              <div className="flex-1 min-w-56">
                <ErpInput
                  placeholder="Search code, customer, phone, email or GSTIN..."
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                />
              </div>
              <ErpButton size="sm" roleVariant={enquiryOnlyFilter ? 'warning' : 'ghost'} onClick={() => { setEnquiryOnlyFilter((v) => !v); setPage(1); }}>
                {enquiryOnlyFilter ? 'Enquiry / Missing GSTIN: ON' : 'Enquiry / Missing GSTIN'}
              </ErpButton>
              {can360 ? (
                <ErpButton size="sm" roleVariant="primary" icon="view" disabled={!selectedRow} onClick={() => { if (selectedRow) openC360(selectedRow, 'SUMMARY'); }}>
                  360° View
                </ErpButton>
              ) : null}
              {canCreateSale ? (
                <ErpButton size="sm" roleVariant="save" icon="sales" onClick={() => openNewSaleFor(selectedRow)}>
                  New Sale
                </ErpButton>
              ) : null}
              {canEdit ? (
                <ErpButton size="sm" roleVariant="secondary" icon="edit" disabled={!selectedRow} onClick={() => { if (selectedRow) void openPartyEdit({ ...selectedRow, id: selectedRow.realId }); }}>
                  Edit
                </ErpButton>
              ) : null}
              {canDelete ? (
                <ErpButton size="sm" roleVariant="delete" icon="delete" disabled={!selectedRow || selectedRow.realId == null} onClick={() => { if (selectedRow && selectedRow.realId != null) setConfirmState({ title: 'Delete Customer', message: `Permanently delete "${selectedRow.name}"? Deletion is blocked if linked transactions exist.`, onConfirm: () => deleteMut.mutate({ ...selectedRow, id: selectedRow.realId, partyType: 'CUSTOMER' }) }); }}>
                  Delete
                </ErpButton>
              ) : null}
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
              {canImport ? (
                <ErpButton size="sm" roleVariant="secondary" icon="import" onClick={() => openDeepLink({ moduleKey: 'IMPORT', reference: 'customers', source: 'Customers Master' })}>
                  Import Excel
                </ErpButton>
              ) : null}
              {canExport ? <ExportMenu onExportExcel={() => exportCustomers('XLSX')} onExportCsv={() => exportCustomers('CSV')} onExportPdf={() => exportCustomers('PDF')} /> : null}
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
            unitLabel="customers"
            highlightedRowId={selectedRow?.id ?? null}
            onRowClick={(row) => {
              setSelectedRow(row);
              setPartyModal({ mode: 'VIEW', party: { ...row, id: row.realId } });
            }}
            hideCsvButton
            onExportCsv={() => exportCustomers('CSV')}
            emptyMessage="No customers found — add a customer or update the current search."
          />
        }
      />

      <PartyDialogModal
        open={Boolean(partyModal)}
        partyType="CUSTOMER"
        initialMode={partyModal?.mode ?? 'CREATE'}
        party={partyModal?.party ?? null}
        canEdit={canEdit}
        onClose={() => setPartyModal(null)}
        onSaved={(saved) => {
          if (customer360 && saved.id && customer360.id === saved.id) {
            setCustomer360(saved);
            void qc.invalidateQueries({ queryKey: ['c360', saved.id] });
          }
        }}
        onOpenAudit={(p) => { if (p.id) setAuditTarget({ id: p.id, label: p.partyCode || p.name }); }}
      />

      <RecordAuditDrawer
        open={Boolean(auditTarget)}
        entityType="CUSTOMER"
        entityId={auditTarget?.id}
        referenceLabel={auditTarget?.label}
        onClose={() => setAuditTarget(null)}
      />

      <ModalFrame open={Boolean(customer360)} size="workspace" title={`Customer 360° — ${customer360?.name ?? ''}`} subtitle="Complete customer profile, quotations, invoices, receivables, payments, contacts, notes and documents" icon="view" onClose={() => setCustomer360(null)}>
        <div className="space-y-3 text-xs">
          {customer360 ? (
            <div className="erp-card p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <strong className="erp-fg-primary">Customer Details</strong>
                  <StatusBadge status={customer360.active === false ? 'Inactive' : 'Active'} tone={customer360.active === false ? 'neutral' : 'success'} />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {canPriceRules ? <ErpButton size="sm" roleVariant="secondary" icon="tag" onClick={() => setPriceListOpen(true)}>Price List</ErpButton> : null}
                  {canEdit ? <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => void openPartyEdit(customer360)}>Edit Customer</ErpButton> : null}
                  {canCreateSale ? <ErpButton size="sm" roleVariant="save" icon="sales" disabled={customer360.active === false} onClick={() => openNewSaleFor(customer360)}>New Sale</ErpButton> : null}
                  <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => { void qc.invalidateQueries({ queryKey: ['c360', cId] }); void qc.invalidateQueries({ queryKey: ['party-comm-prefs', cId] }); }}>Refresh</ErpButton>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div><span className="erp-fg-neutral">Customer Code: </span><strong className="erp-mono">{customer360.partyCode || '—'}</strong></div>
                <div><span className="erp-fg-neutral">GSTIN: </span><strong className="erp-mono erp-fg-purple">{customer360.gstin || 'Unregistered'}</strong></div>
                <div><span className="erp-fg-neutral">Contact Person: </span><strong>{customer360.contactPerson || '—'}</strong></div>
                <div><span className="erp-fg-neutral">Mobile: </span><strong className="erp-fg-teal">{customer360.phone || '—'}</strong></div>
                <div><span className="erp-fg-neutral">Email: </span><strong className="erp-fg-primary">{customer360.email || '—'}</strong></div>
                <div><span className="erp-fg-neutral">Address: </span><strong>{customer360.address || '—'}</strong></div>
              </div>
            </div>
          ) : null}

          <KpiCardRow
            items={[
              { id: 'out', label: 'Outstanding Receivable', value: formatInr(s?.outstandingReceivable ?? 0), pill: 'Due', pillTone: 'primary', icon: 'wallet', tone: 'primary' },
              { id: 'qt', label: 'Open Quotations', value: `${formatInr(s?.openQuotationValue ?? 0)}`, pill: 'Active', pillTone: 'success', icon: 'approve', tone: 'success', sublabel: `${s?.openQuotationCount ?? 0} open` },
              { id: 'tot', label: 'Total Sales', value: formatInr(s?.totalSales ?? 0), pill: 'Total', pillTone: 'purple', icon: 'amount', tone: 'purple' },
              { id: 'lp', label: 'Last Payment', value: formatInr(s?.lastPaymentAmount ?? 0), pill: 'Paid', pillTone: 'orange', icon: 'payment', tone: 'orange', sublabel: s?.lastPaymentDate ? formatBusinessDate(s.lastPaymentDate) : '—' },
            ]}
          />

          <div className="flex flex-wrap gap-1.5 border-b pb-2">
            {(
              [
                ['SUMMARY', 'Overview'],
                ['CONTACTS', 'Contacts'],
                ['QUOTATIONS', 'Quotations'],
                ['INVOICES', 'Invoices'],
                ['PAYMENTS', 'Payments'],
                ['NOTES', 'Notes'],
                ['DOCUMENTS', 'Documents'],
              ] as const
            ).map(([k, lbl]) => (
              <ErpButton key={k} size="sm" roleVariant={cTab === k ? 'primary' : 'ghost'} onClick={() => setCTab(k)}>{lbl}</ErpButton>
            ))}
          </div>

          {cTab === 'SUMMARY' ? (
            summary360.isLoading ? <p className="erp-fg-neutral m-0">Loading summary...</p> : (
              <div className="space-y-3">
                {ch ? (
                  <div className="erp-card p-3 flex flex-wrap gap-4">
                    <span>Overdue: <strong className="erp-mono erp-fg-danger">{formatInr(ch.overdueAmount ?? 0)} ({ch.overdueCount ?? 0})</strong></span>
                    <span>Credit Limit: <strong className="erp-mono">{formatInr(ch.creditLimit ?? 0)}</strong></span>
                    <span>Credit Used: <strong className="erp-mono erp-fg-warning">{Number(ch.creditUsedPercent ?? 0).toFixed(1)}%</strong></span>
                  </div>
                ) : null}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <strong>Recent Quotations ({s?.recentQuotations?.length ?? 0})</strong>
                    <ErpDataTable
                      data={(s?.recentQuotations ?? []).map((q) => ({ ...q }))}
                      columns={[
                        { accessorKey: 'no', header: 'Quotation', cell: ({ row }) => <span className="erp-mono erp-fg-indigo font-bold">{row.original.no}</span> },
                        { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
                        { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
                        { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'DRAFT'} />, meta: { align: 'center' } },
                      ]}
                      onRowClick={(q) => { setCustomer360(null); openDeepLink({ moduleKey: 'QUOTATION', reference: q.no, source: 'Customer 360' }); }}
                      emptyMessage="No recent quotations."
                    />
                  </div>
                  <div className="space-y-1.5">
                    <strong>Recent Invoices ({s?.recentInvoices?.length ?? 0})</strong>
                    <ErpDataTable
                      data={(s?.recentInvoices ?? []).map((inv) => ({ ...inv }))}
                      columns={[
                        { accessorKey: 'invoiceNo', header: 'Invoice', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.invoiceNo}</span> },
                        { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                        { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' },
                        { accessorKey: 'totalAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
                        { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.outstanding ?? 0)}</span>, meta: { align: 'right' } },
                      ]}
                      onRowClick={(inv) => { setCustomer360(null); openDeepLink({ moduleKey: 'SALE', reference: inv.invoiceNo, source: 'Customer 360' }); }}
                      emptyMessage="No recent invoices."
                    />
                  </div>
                </div>
              </div>
            )
          ) : null}

          {cTab === 'INVOICES' ? (
            <ErpDataTable
              data={invoices360.data ?? []}
              columns={[
                { accessorKey: 'invoiceNo', header: 'Invoice No.', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.invoiceNo}</span> },
                { accessorKey: 'invoiceDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.invoiceDate) },
                { accessorKey: 'warehouseName', header: 'Godown', cell: ({ row }) => row.original.warehouseName || '—' },
                { accessorKey: 'totalAmount', header: 'Amount', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.totalAmount ?? 0)}</span>, meta: { align: 'right' } },
                { accessorKey: 'paidAmount', header: 'Paid', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(row.original.paidAmount ?? 0)}</span>, meta: { align: 'right' } },
                { accessorKey: 'outstanding', header: 'Outstanding', cell: ({ row }) => <span className="erp-mono erp-fg-danger">{formatInr(row.original.outstanding ?? 0)}</span>, meta: { align: 'right' } },
                { id: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.paymentStatus || row.original.documentStatus || 'PENDING'} />, meta: { align: 'center' } },
              ]}
              onRowClick={(inv) => { setCustomer360(null); openDeepLink({ moduleKey: 'SALE', reference: inv.invoiceNo, source: 'Customer 360' }); }}
              emptyMessage="No invoices found."
            />
          ) : null}

          {cTab === 'QUOTATIONS' ? (
            <ErpDataTable
              data={quotes360.data ?? []}
              columns={[
                { accessorKey: 'no', header: 'Quotation No.', cell: ({ row }) => <span className="erp-mono erp-fg-indigo font-bold">{row.original.no}</span> },
                { accessorKey: 'date', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.date) },
                { accessorKey: 'valid', header: 'Valid Upto', cell: ({ row }) => formatBusinessDate(row.original.valid) },
                { accessorKey: 'salesperson', header: 'Salesperson', cell: ({ row }) => row.original.salesperson || '—' },
                { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
                { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'DRAFT'} />, meta: { align: 'center' } },
                { accessorKey: 'followUp', header: 'Follow-up', cell: ({ row }) => row.original.followUp || '—' },
              ]}
              onRowClick={(q) => { setCustomer360(null); openDeepLink({ moduleKey: 'QUOTATION', reference: q.no, source: 'Customer 360' }); }}
              emptyMessage="No quotations found."
            />
          ) : null}

          {cTab === 'PAYMENTS' ? (
            <ErpDataTable
              data={payments360.data ?? []}
              columns={[
                { id: 'pid', header: 'Payment ID', cell: ({ row }) => <span className="erp-mono erp-fg-primary">PAY-{row.original.id}</span> },
                { accessorKey: 'paymentDate', header: 'Date', cell: ({ row }) => formatBusinessDate(row.original.paymentDate) },
                { accessorKey: 'invoiceNo', header: 'Invoice', cell: ({ row }) => <span className="erp-mono erp-fg-indigo">{row.original.invoiceNo || '—'}</span> },
                { accessorKey: 'paymentMode', header: 'Mode', cell: ({ row }) => row.original.paymentMode || '—' },
                { accessorKey: 'referenceNo', header: 'Reference', cell: ({ row }) => row.original.referenceNo || '—' },
                { accessorKey: 'amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono erp-fg-success font-bold">{formatInr(row.original.amount ?? 0)}</span>, meta: { align: 'right' } },
                { accessorKey: 'notes', header: 'Notes', cell: ({ row }) => row.original.notes || '—' },
              ]}
              onRowClick={(p) => { if (p.invoiceNo) { setCustomer360(null); openDeepLink({ moduleKey: 'SALE', reference: p.invoiceNo, source: 'Customer 360' }); } }}
              emptyMessage="No payments found."
            />
          ) : null}

          {cTab === 'CONTACTS' ? (
            <div className="space-y-3">
              <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveCommPrefsMut.mutate(); }}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <ErpToggleSwitch
                    id="c360-auto-cc"
                    disabled={!canEdit}
                    checked={commPrefs.autoCcBccEnabled}
                    onChange={(next) => setCommPrefs((p) => ({ ...p, autoCcBccEnabled: next }))}
                    label="Auto-populate CC / BCC & WhatsApp Copy"
                  />
                  {canEdit ? <ErpButton type="submit" size="sm" roleVariant="save" icon="save">Save CC / BCC</ErpButton> : null}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <FormField label="Default Email CC" htmlFor="c360-cc"><ErpInput id="c360-cc" disabled={!canEdit} placeholder="comma or semicolon separated" value={commPrefs.defaultCc} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultCc: e.target.value }))} /></FormField>
                  <FormField label="Default Email BCC" htmlFor="c360-bcc"><ErpInput id="c360-bcc" disabled={!canEdit} placeholder="comma or semicolon separated" value={commPrefs.defaultBcc} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultBcc: e.target.value }))} /></FormField>
                  <FormField label="WhatsApp Copy Numbers" htmlFor="c360-wa"><ErpInput id="c360-wa" disabled={!canEdit} placeholder="10-digit numbers, comma separated" value={commPrefs.defaultWhatsappCopy} onChange={(e) => setCommPrefs((p) => ({ ...p, defaultWhatsappCopy: e.target.value }))} /></FormField>
                </div>
              </form>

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
                    <div className="flex flex-wrap gap-4">
                      <ErpToggleSwitch id="cc-pri" checked={contactForm.primary} onChange={(n) => setContactForm((p) => ({ ...p, primary: n, emailRecipient: n ? true : p.emailRecipient, whatsappRecipient: n ? true : p.whatsappRecipient }))} label="Primary" />
                      <ErpToggleSwitch id="cc-em" checked={contactForm.emailRecipient} onChange={(n) => setContactForm((p) => ({ ...p, emailRecipient: n }))} label="Auto-Email" />
                      <ErpToggleSwitch id="cc-wa" checked={contactForm.whatsappRecipient} onChange={(n) => setContactForm((p) => ({ ...p, whatsappRecipient: n }))} label="Auto-WhatsApp" />
                    </div>
                    <div className="flex gap-1.5">
                      {contactForm.id != null ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setContactForm(EMPTY_CONTACT)}>Cancel Edit</ErpButton> : null}
                      <ErpButton type="submit" size="sm" roleVariant="save" icon="save">{contactForm.id != null ? 'Update Contact' : 'Add Contact'}</ErpButton>
                    </div>
                  </div>
                </form>
              ) : null}

              <ErpDataTable
                data={contacts360.data ?? []}
                columns={[
                  { accessorKey: 'name', header: 'Name' },
                  { accessorKey: 'designation', header: 'Designation', cell: ({ row }) => row.original.designation || '—' },
                  { accessorKey: 'department', header: 'Department', cell: ({ row }) => row.original.department || '—' },
                  { accessorKey: 'mobile', header: 'Mobile', cell: ({ row }) => row.original.mobile || '—' },
                  { accessorKey: 'email', header: 'Email', cell: ({ row }) => row.original.email || '—' },
                  { accessorKey: 'primary', header: 'Primary', cell: ({ row }) => row.original.primary ? <StatusBadge status="YES" tone="success" /> : <span className="erp-fg-neutral">—</span>, meta: { align: 'center' } },
                  { accessorKey: 'emailRecipient', header: 'Auto-Email', cell: ({ row }) => row.original.emailRecipient !== false ? <StatusBadge status="ON" tone="info" /> : <span className="erp-fg-neutral">OFF</span>, meta: { align: 'center' } },
                  { accessorKey: 'whatsappRecipient', header: 'Auto-WhatsApp', cell: ({ row }) => row.original.whatsappRecipient !== false ? <StatusBadge status="ON" tone="success" /> : <span className="erp-fg-neutral">OFF</span>, meta: { align: 'center' } },
                  ...(canEdit
                    ? [{
                        id: 'actions',
                        header: 'Actions',
                        cell: ({ row }: { row: { original: C360Contact } }) => {
                          const c = row.original;
                          return (
                            <ActionMenu items={[
                              { id: 'edit', label: 'Edit Contact', icon: 'edit', onSelect: () => setContactForm({ id: c.id, name: c.name, designation: c.designation ?? '', department: c.department ?? '', mobile: c.mobile ?? '', email: c.email ?? '', primary: Boolean(c.primary), emailRecipient: c.emailRecipient !== false, whatsappRecipient: c.whatsappRecipient !== false, notes: c.notes ?? '', rowVersion: c.rowVersion }) },
                              { id: 'del', label: 'Delete Contact', icon: 'delete', dividerBefore: true, onSelect: () => setConfirmState({ title: 'Delete Contact', message: `Delete contact "${c.name}"?`, onConfirm: () => delContactMut.mutate(c) }) },
                            ]} />
                          );
                        },
                        meta: { align: 'center' as const },
                      }]
                    : []),
                ]}
                emptyMessage="No contacts added yet."
              />
            </div>
          ) : null}

          {cTab === 'NOTES' ? (
            <div className="space-y-3">
              {canEdit ? (
                <form className="space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveNoteMut.mutate(); }}>
                  <ErpTextarea rows={3} placeholder="Add customer note..." value={noteForm.note} onChange={(e) => setNoteForm((p) => ({ ...p, note: e.target.value }))} />
                  <div className="flex justify-end gap-2">
                    {noteForm.id != null ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setNoteForm({ note: '', rowVersion: 0 })}>Cancel Edit</ErpButton> : null}
                    <ErpButton type="submit" size="sm" roleVariant="save" icon="save">{noteForm.id != null ? 'Update Note' : 'Add Note'}</ErpButton>
                  </div>
                </form>
              ) : null}
              <ErpDataTable
                data={notes360.data ?? []}
                columns={[
                  { id: 'ts', header: 'Date / Time', cell: ({ row }) => formatBusinessDateTime(row.original.updatedAt || row.original.createdAt) },
                  { id: 'usr', header: 'User', cell: ({ row }) => row.original.updatedBy || row.original.createdBy || '—' },
                  { accessorKey: 'note', header: 'Note' },
                  ...(canEdit
                    ? [{
                        id: 'actions',
                        header: 'Actions',
                        cell: ({ row }: { row: { original: C360Note } }) => {
                          const n = row.original;
                          return (
                            <ActionMenu items={[
                              { id: 'edit', label: 'Edit Note', icon: 'edit', onSelect: () => setNoteForm({ id: n.id, note: n.note, rowVersion: n.rowVersion }) },
                              { id: 'del', label: 'Delete Note', icon: 'delete', dividerBefore: true, onSelect: () => setConfirmState({ title: 'Delete Note', message: 'Delete this customer note?', onConfirm: () => delNoteMut.mutate(n) }) },
                            ]} />
                          );
                        },
                        meta: { align: 'center' as const },
                      }]
                    : []),
                ]}
                emptyMessage="No notes added yet."
              />
            </div>
          ) : null}

          {cTab === 'DOCUMENTS' ? (
            <div className="space-y-3">
              {canEdit ? (
                <div className="flex flex-wrap items-center gap-2">
                  <ErpInput type="file" onChange={(e) => setDocFile(e.target.files?.[0] ?? null)} />
                  <ErpButton size="sm" roleVariant="save" icon="attachment" disabled={!docFile || uploadDocMut.isPending} onClick={() => uploadDocMut.mutate()}>Upload Document</ErpButton>
                </div>
              ) : null}
              <ErpDataTable
                data={docs360.data ?? []}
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
                                  const blob = await fetchAuthenticatedBlob(`/api/support/documents/CUSTOMER/${cId}/attachments/${d.id}`, d.fileName || 'document');
                                  window.open(blob.blobUrl, '_blank', 'noopener');
                                  window.setTimeout(() => URL.revokeObjectURL(blob.blobUrl), 60_000);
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
                emptyMessage="No documents uploaded."
              />
            </div>
          ) : null}
        </div>
      </ModalFrame>

      <ModalFrame open={priceListOpen} size="xl" title={`Customer Price List & Quantity Slabs — ${customer360?.name ?? ''}`} icon="tag" onClose={() => setPriceListOpen(false)}>
        <div className="space-y-3 text-xs">
          {ch ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Opening</div><strong className="erp-mono">{formatInr(ch.openingBalance ?? 0)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Unpaid Invoices</div><strong className="erp-mono erp-fg-danger">{formatInr(ch.unpaidInvoicesTotal ?? 0)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Net Receivable</div><strong className="erp-mono erp-fg-warning">{formatInr(ch.netReceivable ?? 0)}</strong></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Credit Limit</div><strong className="erp-mono erp-fg-primary">{formatInr(ch.creditLimit ?? 0)}</strong></div>
            </div>
          ) : null}
          {canPriceRules ? (
            <form className="erp-card p-3 space-y-2" onSubmit={(e: FormEvent) => { e.preventDefault(); saveRuleMut.mutate(); }}>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end">
                <FormField label="Item" required htmlFor="pr-item">
                  <ErpSelect
                    id="pr-item"
                    value={ruleForm.itemCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      const matched = (itemsLookupQ.data ?? []).find((it) => it.itemCode === code);
                      setRuleForm((p) => ({
                        ...p,
                        itemCode: code,
                        specialRate: matched && p.id == null ? String(matched.sellingPrice ?? 0) : p.specialRate,
                      }));
                    }}
                  >
                    <option value="">Select item...</option>
                    {(itemsLookupQ.data ?? []).map((it) => (
                      <option key={it.itemCode} value={it.itemCode}>{it.itemCode} — {it.description}</option>
                    ))}
                  </ErpSelect>
                </FormField>
                <FormField label="Min Qty" required htmlFor="pr-qty"><ErpInput id="pr-qty" type="number" step="0.01" value={ruleForm.minQty} onChange={(e) => setRuleForm((p) => ({ ...p, minQty: e.target.value }))} /></FormField>
                <FormField label="Rate (₹)" required htmlFor="pr-rate"><ErpInput id="pr-rate" type="number" step="0.01" value={ruleForm.specialRate} onChange={(e) => setRuleForm((p) => ({ ...p, specialRate: e.target.value }))} /></FormField>
                <FormField label="Discount %" htmlFor="pr-disc"><ErpInput id="pr-disc" type="number" step="0.01" value={ruleForm.discountPercent} onChange={(e) => setRuleForm((p) => ({ ...p, discountPercent: e.target.value }))} /></FormField>
                <FormField label="Valid From" htmlFor="pr-vf"><ErpDatePicker id="pr-vf" value={ruleForm.validFrom} onChange={(v) => setRuleForm((p) => ({ ...p, validFrom: v }))} /></FormField>
                <FormField label="Valid To" htmlFor="pr-vt"><ErpDatePicker id="pr-vt" value={ruleForm.validTo} onChange={(v) => setRuleForm((p) => ({ ...p, validTo: v }))} /></FormField>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex-1 min-w-48"><ErpInput placeholder="Rule notes" value={ruleForm.notes} onChange={(e) => setRuleForm((p) => ({ ...p, notes: e.target.value }))} /></div>
                <ErpToggleSwitch id="pr-act" checked={ruleForm.active} onChange={(next) => setRuleForm((p) => ({ ...p, active: next }))} label="Active" />
                {ruleForm.id != null ? <ErpButton size="sm" roleVariant="ghost" onClick={() => setRuleForm(EMPTY_RULE)}>Cancel Edit</ErpButton> : null}
                <ErpButton type="submit" size="sm" roleVariant="save" icon="save">{ruleForm.id != null ? 'Update Rule' : 'Add Rule'}</ErpButton>
              </div>
            </form>
          ) : null}
          <ErpDataTable
            data={rules360.data ?? []}
            columns={[
              { accessorKey: 'itemCode', header: 'Item Code', cell: ({ row }) => <span className="erp-mono erp-fg-primary font-bold">{row.original.itemCode}</span> },
              { accessorKey: 'itemDescription', header: 'Item', cell: ({ row }) => row.original.itemDescription || '—' },
              { accessorKey: 'minQty', header: 'Qty', meta: { align: 'right' } },
              { accessorKey: 'specialRate', header: 'Rate (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(row.original.specialRate)}</span>, meta: { align: 'right' } },
              { accessorKey: 'discountPercent', header: 'Discount %', cell: ({ row }) => `${row.original.discountPercent}%`, meta: { align: 'right' } },
              { id: 'period', header: 'Period', cell: ({ row }) => (row.original.validFrom || row.original.validTo) ? `${formatBusinessDate(row.original.validFrom)} → ${formatBusinessDate(row.original.validTo)}` : 'Always' },
              { accessorKey: 'notes', header: 'Notes', cell: ({ row }) => row.original.notes || '—' },
              { accessorKey: 'active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.active ? 'Active' : 'Inactive'} tone={row.original.active ? 'success' : 'neutral'} />, meta: { align: 'center' } },
              ...(canPriceRules
                ? [{
                    id: 'actions',
                    header: 'Actions',
                    cell: ({ row }: { row: { original: C360PriceRule } }) => {
                      const r = row.original;
                      return (
                        <ActionMenu items={[
                          { id: 'edit', label: 'Edit Rule', icon: 'edit', onSelect: () => setRuleForm({ id: r.id, itemCode: r.itemCode, minQty: String(r.minQty), specialRate: String(r.specialRate), discountPercent: String(r.discountPercent), validFrom: r.validFrom ?? '', validTo: r.validTo ?? '', notes: r.notes ?? '', active: r.active, rowVersion: r.rowVersion }) },
                          { id: 'del', label: 'Delete Rule', icon: 'delete', dividerBefore: true, onSelect: () => setConfirmState({ title: 'Delete Price Rule', message: `Remove price rule for ${r.itemCode}?`, onConfirm: () => delRuleMut.mutate(r) }) },
                        ]} />
                      );
                    },
                    meta: { align: 'center' as const },
                  }]
                : []),
            ]}
            emptyMessage="No special price rules configured."
          />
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
