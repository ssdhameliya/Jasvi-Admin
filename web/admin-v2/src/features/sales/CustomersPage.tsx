import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu } from '../../components/erp/ActionMenu';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ErpDataTable } from '../../components/erp/ErpDataTable';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { MasterCrudTemplate } from '../../components/templates/PageTemplates';
import { apiRequest } from '../../core/api/httpClient';
import { formatBusinessDate, formatInr } from '../../core/clock/businessClock';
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

type C360Tab = 'SUMMARY' | 'INVOICES' | 'QUOTATIONS' | 'PAYMENTS' | 'CONTACTS' | 'NOTES' | 'CREDIT_RULES';

type CustomerRow = Omit<MasterPartyDto, 'id'> & { id: number };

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

export function CustomersPage() {
  const [search, setSearch] = useState('');
  const [editModal, setEditModal] = useState<MasterPartyDto | null>(null);
  const [customer360, setCustomer360] = useState<MasterPartyDto | null>(null);
  const [cTab, setCTab] = useState<C360Tab>('SUMMARY');

  const [newContact, setNewContact] = useState({ name: '', designation: '', department: '', mobile: '', email: '', primary: false, emailRecipient: true, whatsappRecipient: true, notes: '' });
  const [newNote, setNewNote] = useState('');
  const [newRule, setNewRule] = useState({ itemCode: '', minQty: '1', specialRate: '0', discountPercent: '0', validFrom: '', validTo: '', notes: '' });

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { hasPermission, isAdmin } = useAuth();
  const canEdit = isAdmin || hasPermission('CUSTOMER.EDIT') || hasPermission('PARTY.EDIT');
  const canDelete = isAdmin || hasPermission('CUSTOMER.DELETE') || hasPermission('PARTY.DELETE');

  const query = useQuery({
    queryKey: ['master', 'parties', 'CUSTOMER'],
    queryFn: async ({ signal }) => (await apiRequest<MasterPartyDto[]>('/api/master/parties?type=CUSTOMER', { signal })).data ?? [],
  });

  const openAddCustomer = async () => {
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
  const credit360 = useQuery({ queryKey: ['c360', cId, 'credit-health'], enabled: Boolean(cId) && (cTab === 'CREDIT_RULES' || cTab === 'SUMMARY'), queryFn: async ({ signal }) => (await apiRequest<C360CreditHealth>(`/api/customer-360/${cId}/credit-health`, { signal })).data });
  const rules360 = useQuery({ queryKey: ['c360', cId, 'price-rules'], enabled: Boolean(cId) && cTab === 'CREDIT_RULES', queryFn: async ({ signal }) => (await apiRequest<C360PriceRule[]>(`/api/customer-360/${cId}/price-rules`, { signal })).data ?? [] });

  const saveMut = useMutation({
    mutationFn: async (p: MasterPartyDto) =>
      apiRequest('/api/master/parties', {
        method: p.id !== undefined ? 'PUT' : 'POST',
        body: {
          id: p.id ?? null,
          partyType: 'CUSTOMER',
          partyCode: p.partyCode.trim(),
          name: p.name.trim(),
          contactPerson: p.contactPerson ?? '',
          phone: p.phone ?? '',
          email: p.email ?? '',
          gstin: p.gstin ?? '',
          address: p.address ?? '',
          openingBalance: Number(p.openingBalance ?? 0),
          active: p.active ?? true,
          rowVersion: p.rowVersion ?? 0,
          creditLimit: p.creditLimit === undefined || p.creditLimit === null ? null : Number(p.creditLimit),
          enquiryOnly: Boolean(p.enquiryOnly),
        },
      }),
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

  const addContactMut = useMutation({
    mutationFn: async () => apiRequest(`/api/customer-360/${cId}/contacts`, { method: 'POST', body: { ...newContact, rowVersion: 0 } }),
    onSuccess: () => {
      setNewContact({ name: '', designation: '', department: '', mobile: '', email: '', primary: false, emailRecipient: true, whatsappRecipient: true, notes: '' });
      void qc.invalidateQueries({ queryKey: ['c360', cId, 'contacts'] });
      pushToast({ tone: 'success', title: 'Contact Saved' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Contact Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delContactMut = useMutation({
    mutationFn: async (c: C360Contact) => apiRequest(`/api/customer-360/${cId}/contacts/${c.id}?rowVersion=${c.rowVersion}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['c360', cId, 'contacts'] }),
  });

  const addNoteMut = useMutation({
    mutationFn: async () => apiRequest(`/api/customer-360/${cId}/notes`, { method: 'POST', body: { note: newNote.trim(), rowVersion: 0 } }),
    onSuccess: () => {
      setNewNote('');
      void qc.invalidateQueries({ queryKey: ['c360', cId, 'notes'] });
      pushToast({ tone: 'success', title: 'Note Added' });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Note Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const delNoteMut = useMutation({
    mutationFn: async (n: C360Note) => apiRequest(`/api/customer-360/${cId}/notes/${n.id}?rowVersion=${n.rowVersion}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['c360', cId, 'notes'] }),
  });

  const addRuleMut = useMutation({
    mutationFn: async () =>
      apiRequest(`/api/customer-360/${cId}/price-rules`, {
        method: 'POST',
        body: {
          itemCode: newRule.itemCode.trim(),
          minQty: Number(newRule.minQty) || 1,
          specialRate: Number(newRule.specialRate) || 0,
          discountPercent: Number(newRule.discountPercent) || 0,
          validFrom: newRule.validFrom || null,
          validTo: newRule.validTo || null,
          notes: newRule.notes.trim(),
          active: true,
          rowVersion: 0,
        },
      }),
    onSuccess: () => {
      setNewRule({ itemCode: '', minQty: '1', specialRate: '0', discountPercent: '0', validFrom: '', validTo: '', notes: '' });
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
    .map((r, i) => ({ ...r, id: r.id ?? -(i + 1) }));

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
              { id: '360', label: 'Customer 360', icon: 'view', onSelect: () => { setCTab('SUMMARY'); setCustomer360(row.original); } },
              ...(canEdit ? [{ id: 'edit', label: 'Edit Customer', icon: 'edit' as const, onSelect: () => setEditModal({ ...EMPTY_PARTY, ...row.original, partyType: 'CUSTOMER' }) }] : []),
              ...(canDelete ? [{ id: 'del', label: 'Delete', icon: 'delete' as const, dividerBefore: true, onSelect: () => deleteMut.mutate(row.original) }] : []),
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

  return (
    <>
      <MasterCrudTemplate
        title="Customers & Customer 360"
        subtitle="Live customer directory matching MasterDtos.PartyDto & full 7-tab Customer 360"
        icon="customer"
        actions={
          <div className="flex gap-2">
            <ErpButton roleVariant="create" size="sm" icon="create" onClick={() => void openAddCustomer()}>Add Customer</ErpButton>
            <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void query.refetch()}>Refresh</ErpButton>
          </div>
        }
        toolbar={<ErpInput placeholder="Search code, name, contact, phone, email, GSTIN..." value={search} onChange={(e) => setSearch(e.target.value)} />}
        content={<ErpDataTable data={filtered} columns={columns} onRowClick={(r) => { setCTab('SUMMARY'); setCustomer360(r); }} emptyMessage={query.isLoading ? 'Loading customers...' : 'No customers found.'} />}
      />

      <ModalFrame open={Boolean(editModal)} size="lg" title={editModal?.id !== undefined ? 'Edit Customer' : 'Add Customer'} icon="customer" onClose={() => setEditModal(null)}>
        {editModal ? (
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveMut.mutate(editModal); }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <FormField label="Code" icon="tag" required htmlFor="cu-code"><ErpInput id="cu-code" value={editModal.partyCode} onChange={(e) => setEditModal((p) => (p ? { ...p, partyCode: e.target.value } : p))} /></FormField>
              <FormField label="Name" icon="customer" required htmlFor="cu-name"><ErpInput id="cu-name" value={editModal.name} onChange={(e) => setEditModal((p) => (p ? { ...p, name: e.target.value } : p))} /></FormField>
              <FormField label="Contact Person" icon="customer" htmlFor="cu-cp"><ErpInput id="cu-cp" value={editModal.contactPerson} onChange={(e) => setEditModal((p) => (p ? { ...p, contactPerson: e.target.value } : p))} /></FormField>
              <FormField label="Phone" icon="phone" htmlFor="cu-ph"><ErpInput id="cu-ph" value={editModal.phone} onChange={(e) => setEditModal((p) => (p ? { ...p, phone: e.target.value } : p))} /></FormField>
              <FormField label="Email" icon="email" htmlFor="cu-em"><ErpInput id="cu-em" type="email" value={editModal.email} onChange={(e) => setEditModal((p) => (p ? { ...p, email: e.target.value } : p))} /></FormField>
              <FormField label="GSTIN" icon="company" htmlFor="cu-gst"><ErpInput id="cu-gst" value={editModal.gstin} onChange={(e) => setEditModal((p) => (p ? { ...p, gstin: e.target.value.toUpperCase() } : p))} /></FormField>
              <FormField label="Opening Balance (₹)" icon="wallet" htmlFor="cu-ob"><ErpInput id="cu-ob" type="number" step="0.01" value={String(editModal.openingBalance ?? 0)} onChange={(e) => setEditModal((p) => (p ? { ...p, openingBalance: Number(e.target.value) || 0 } : p))} /></FormField>
              <FormField label="Credit Limit (₹)" icon="amount" htmlFor="cu-cl"><ErpInput id="cu-cl" type="number" step="0.01" value={editModal.creditLimit != null ? String(editModal.creditLimit) : ''} onChange={(e) => setEditModal((p) => (p ? { ...p, creditLimit: e.target.value ? Number(e.target.value) : null } : p))} /></FormField>
              <FormField label="Status" icon="approve" htmlFor="cu-st">
                <ErpSelect id="cu-st" value={editModal.active ? 'ACTIVE' : 'INACTIVE'} onChange={(e) => setEditModal((p) => (p ? { ...p, active: e.target.value === 'ACTIVE' } : p))}>
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                </ErpSelect>
              </FormField>
            </div>
            <FormField label="Address" icon="folder" htmlFor="cu-addr"><ErpTextarea id="cu-addr" value={editModal.address} onChange={(e) => setEditModal((p) => (p ? { ...p, address: e.target.value } : p))} /></FormField>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setEditModal(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveMut.isPending}>Save Customer</ErpButton>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      <ModalFrame open={Boolean(customer360)} size="xl" title={`Customer 360 — ${customer360?.name ?? ''}`} subtitle={`${customer360?.partyCode ?? ''} • ${customer360?.gstin || 'Unregistered'}`} icon="view" onClose={() => setCustomer360(null)}>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5 border-b pb-2">
            {(
              [
                ['SUMMARY', 'Summary'],
                ['INVOICES', 'Invoices'],
                ['QUOTATIONS', 'Quotations'],
                ['PAYMENTS', 'Payments'],
                ['CONTACTS', 'Contacts'],
                ['NOTES', 'Notes'],
                ['CREDIT_RULES', 'Credit & Price Rules'],
              ] as const
            ).map(([k, lbl]) => (
              <ErpButton key={k} size="sm" roleVariant={cTab === k ? 'primary' : 'ghost'} onClick={() => setCTab(k)}>{lbl}</ErpButton>
            ))}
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
              </div>
            )
          ) : null}

          {cTab === 'INVOICES' ? (
            <div className="space-y-1.5 max-h-80 overflow-y-auto text-xs">
              {(invoices360.data ?? []).map((inv) => (
                <div key={inv.id} className="erp-card p-2.5 flex justify-between gap-2">
                  <div><strong className="erp-mono erp-fg-primary">{inv.invoiceNo}</strong> • {formatBusinessDate(inv.invoiceDate)} • {inv.warehouseName || '—'}</div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={inv.paymentStatus ?? 'OPEN'} />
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
              <form className="grid grid-cols-2 sm:grid-cols-5 gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (newContact.name.trim()) addContactMut.mutate(); }}>
                <ErpInput placeholder="Name*" value={newContact.name} onChange={(e) => setNewContact((p) => ({ ...p, name: e.target.value }))} />
                <ErpInput placeholder="Designation" value={newContact.designation} onChange={(e) => setNewContact((p) => ({ ...p, designation: e.target.value }))} />
                <ErpInput placeholder="Mobile" value={newContact.mobile} onChange={(e) => setNewContact((p) => ({ ...p, mobile: e.target.value }))} />
                <ErpInput placeholder="Email" value={newContact.email} onChange={(e) => setNewContact((p) => ({ ...p, email: e.target.value }))} />
                <ErpButton type="submit" size="sm" roleVariant="create" icon="create">Add Contact</ErpButton>
              </form>
              {(contacts360.data ?? []).map((c) => (
                <div key={c.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
                  <div><strong>{c.name}</strong> {c.designation ? `(${c.designation})` : ''} • {c.mobile || '—'} • {c.email || '—'}</div>
                  <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => delContactMut.mutate(c)}>Remove</ErpButton>
                </div>
              ))}
            </div>
          ) : null}

          {cTab === 'NOTES' ? (
            <div className="space-y-3 text-xs">
              <form className="flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); if (newNote.trim()) addNoteMut.mutate(); }}>
                <ErpInput placeholder="Add customer note..." value={newNote} onChange={(e) => setNewNote(e.target.value)} />
                <ErpButton type="submit" size="sm" roleVariant="save" icon="save">Add Note</ErpButton>
              </form>
              {(notes360.data ?? []).map((n) => (
                <div key={n.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
                  <div><div>{n.note}</div><div className="erp-fg-neutral">{n.createdBy ?? '—'} • {n.createdAt ?? ''}</div></div>
                  <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => delNoteMut.mutate(n)}>Delete</ErpButton>
                </div>
              ))}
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
              <form className="grid grid-cols-2 sm:grid-cols-6 gap-2 items-end" onSubmit={(e: FormEvent) => { e.preventDefault(); if (newRule.itemCode.trim()) addRuleMut.mutate(); }}>
                <ErpInput placeholder="Item Code*" value={newRule.itemCode} onChange={(e) => setNewRule((p) => ({ ...p, itemCode: e.target.value }))} />
                <ErpInput type="number" placeholder="Min Qty" value={newRule.minQty} onChange={(e) => setNewRule((p) => ({ ...p, minQty: e.target.value }))} />
                <ErpInput type="number" placeholder="Rate ₹" value={newRule.specialRate} onChange={(e) => setNewRule((p) => ({ ...p, specialRate: e.target.value }))} />
                <ErpInput type="number" placeholder="Disc %" value={newRule.discountPercent} onChange={(e) => setNewRule((p) => ({ ...p, discountPercent: e.target.value }))} />
                <ErpDatePicker value={newRule.validFrom} onChange={(v) => setNewRule((p) => ({ ...p, validFrom: v }))} />
                <ErpButton type="submit" size="sm" roleVariant="create" icon="create">Add Rule</ErpButton>
              </form>
              {(rules360.data ?? []).map((r) => (
                <div key={r.id} className="erp-card p-2.5 flex items-center justify-between gap-2">
                  <div><strong className="erp-mono erp-fg-primary">{r.itemCode}</strong> {r.itemDescription ?? ''} • Min {r.minQty} • Rate {formatInr(r.specialRate)} • Disc {r.discountPercent}%</div>
                  <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => delRuleMut.mutate(r)}>Remove</ErpButton>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </ModalFrame>
    </>
  );
}
