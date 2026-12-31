import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ErpButton, ErpDatePicker, ErpInput, ErpSelect, ErpTextarea, FormField, StatusBadge } from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { PostingFlowModal } from './PostingFlowModal';
import { apiRequest } from '../../../core/api/httpClient';
import type { MasterPartyDto } from '../../../core/api/salesTypes';
import { formatBusinessDate, formatInr, todayBusinessIso } from '../../../core/clock/businessClock';
import { useLookupValues } from '../../../core/lookups/useLookups';

interface OpenBillDto {
  documentId: number;
  documentType: string;
  invoiceNo: string;
  invoiceDate?: string;
  dueDate?: string;
  totalAmount: number;
  paidAmount: number;
  pendingAmount: number;
  paymentStatus?: string;
}

interface MultiAllocateResult {
  paymentId: number;
  paymentReference: string;
  totalAmount: number;
  allocatedAmount: number;
  unallocatedAmount: number;
  updatedBillCount: number;
  glEntryId?: number | null;
}

interface MasterLookupItem {
  lookupValue: string;
  description?: string;
  active?: boolean;
}

export function MultiBillReceiptModal({
  open,
  onClose,
  documentType = 'SALE',
  onAllocated,
}: {
  open: boolean;
  onClose: () => void;
  documentType?: 'SALE' | 'PURCHASE';
  onAllocated?: () => void;
}) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const modesQ = useLookupValues('PAYMENT_MODE');

  const [partyId, setPartyId] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => todayBusinessIso());
  const [mode, setMode] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [allocMap, setAllocMap] = useState<Record<number, string>>({});
  const [postingDoc, setPostingDoc] = useState<{ type: string; no: string } | null>(null);

  const partiesQ = useQuery({
    queryKey: ['master', 'parties', documentType === 'SALE' ? 'CUSTOMER' : 'SUPPLIER'],
    enabled: open,
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterPartyDto[]>(`/api/master/parties?type=${documentType === 'SALE' ? 'CUSTOMER' : 'SUPPLIER'}`, { signal })).data ?? [],
  });

  const bankLookupsQ = useQuery({
    queryKey: ['master', 'lookups', 'BANK_ACCOUNT'],
    enabled: open,
    queryFn: async ({ signal }) =>
      (await apiRequest<MasterLookupItem[]>('/api/master/lookups/by-category-code?code=BANK_ACCOUNT', { signal })).data ?? [],
  });

  const openBillsQ = useQuery({
    queryKey: ['settlements', 'open-bills', documentType, partyId],
    enabled: open && Boolean(partyId),
    queryFn: async ({ signal }) =>
      (await apiRequest<OpenBillDto[]>(`/api/settlements/open-bills?type=${encodeURIComponent(documentType)}&partyId=${partyId}`, { signal })).data ?? [],
  });

  useEffect(() => {
    if (!mode && modesQ.data?.length) setMode(modesQ.data[0] ?? '');
  }, [mode, modesQ.data]);

  useEffect(() => {
    if (open) {
      setAllocMap({});
      setPaymentDate(todayBusinessIso());
    }
  }, [open, partyId]);

  const isCashMode = mode.trim().toLowerCase().includes('cash');
  const selectedParty = (partiesQ.data ?? []).find((p) => String(p.id) === partyId);
  const bills = openBillsQ.data ?? [];
  const totalAllocated = bills.reduce((sum, b) => sum + (Number(allocMap[b.documentId] ?? '0') || 0), 0);

  const allocateMut = useMutation({
    mutationFn: async () => {
      if (!partyId) throw new Error('Select a party.');
      if (!mode.trim()) throw new Error('Select a payment mode.');
      if (!isCashMode && !bankAccount.trim()) throw new Error('Select a bank account for non-cash mode.');
      const allocations = bills
        .map((b) => ({
          documentId: b.documentId,
          allocatedAmount: Number(allocMap[b.documentId] ?? '0'),
          refType: 'AGAINST_REF',
        }))
        .filter((a) => Number.isFinite(a.allocatedAmount) && a.allocatedAmount > 0);
      if (allocations.length === 0) throw new Error('Enter an allocated amount > 0 on at least one open bill.');
      for (const a of allocations) {
        const bill = bills.find((b) => b.documentId === a.documentId);
        if (bill && a.allocatedAmount > Number(bill.pendingAmount ?? 0) + 0.009) {
          throw new Error(`Allocation for ${bill.invoiceNo} exceeds pending balance (${formatInr(bill.pendingAmount)}).`);
        }
      }
      const res = await apiRequest<MultiAllocateResult>('/api/settlements/multi-allocate', {
        method: 'POST',
        body: {
          documentType,
          partyId: Number(partyId),
          paymentDate,
          totalAmount: Number(totalAllocated.toFixed(2)),
          paymentMode: mode.trim(),
          bankAccount: isCashMode ? '' : bankAccount.trim(),
          referenceNo: referenceNo.trim(),
          receivedFrom: selectedParty?.name ?? '',
          settlementScope: 'MULTI_BILL',
          notes: notes.trim(),
          allocations,
        },
      });
      return res.data;
    },
    onSuccess: (res) => {
      pushToast({
        tone: 'success',
        title: `Multi-Bill Receipt Posted: ${res?.paymentReference ?? ''}`,
        body: `Settled ${res?.updatedBillCount ?? 0} bill(s) for ${formatInr(res?.allocatedAmount ?? totalAllocated)}`,
      });
      void qc.invalidateQueries({ queryKey: ['operations', 'sales'] });
      void qc.invalidateQueries({ queryKey: ['settlements'] });
      void qc.invalidateQueries({ queryKey: ['support', 'payments'] });
      onAllocated?.();
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Multi-Bill Allocation Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const bankOptions = (bankLookupsQ.data ?? [])
    .filter((b) => b.active !== false && b.lookupValue?.trim())
    .map((b) => (b.description?.trim() ? `${b.lookupValue.trim()} - ${b.description.trim()}` : b.lookupValue.trim()));

  return (
    <ModalFrame
      open={open}
      size="workspace"
      icon="payment"
      title={documentType === 'SALE' ? 'Multi-Bill Customer Receipt' : 'Multi-Bill Supplier Payment'}
      subtitle="Bill-by-bill allocation across multiple open invoices with single GL voucher"
      onClose={onClose}
    >
      <form className="space-y-4 text-xs" onSubmit={(e: FormEvent) => { e.preventDefault(); allocateMut.mutate(); }}>
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <FormField label={documentType === 'SALE' ? 'Customer' : 'Supplier'} icon="customer" required htmlFor="mb-party">
            <ErpSelect id="mb-party" value={partyId} onChange={(e) => setPartyId(e.target.value)}>
              <option value="">Select party...</option>
              {(partiesQ.data ?? []).map((p) => <option key={p.id} value={String(p.id)}>{p.partyCode} — {p.name}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Receipt Date" icon="calendar" required htmlFor="mb-dt">
            <ErpDatePicker id="mb-dt" value={paymentDate} onChange={setPaymentDate} />
          </FormField>
          <FormField label="Payment Mode" icon="payment" required htmlFor="mb-mode">
            <ErpSelect id="mb-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="">Select mode...</option>
              {(modesQ.data ?? []).map((m) => <option key={m} value={m}>{m}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="Bank Account" icon="bank" required={!isCashMode} htmlFor="mb-bank">
            <ErpSelect id="mb-bank" value={bankAccount} disabled={isCashMode} onChange={(e) => setBankAccount(e.target.value)}>
              <option value="">{isCashMode ? 'N/A (Cash Mode)' : 'Select bank account...'}</option>
              {bankOptions.map((b) => <option key={b} value={b}>{b}</option>)}
            </ErpSelect>
          </FormField>
          <FormField label="UTR / Reference" icon="tag" htmlFor="mb-ref">
            <ErpInput id="mb-ref" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} />
          </FormField>
        </div>

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-sm">Open Bills ({bills.length})</strong>
            <div className="flex gap-2 items-center">
              <StatusBadge status={`Total Allocated: ${formatInr(totalAllocated)}`} tone="success" />
              <ErpButton
                size="sm"
                roleVariant="secondary"
                onClick={() => {
                  const next: Record<number, string> = {};
                  for (const b of bills) next[b.documentId] = Number(b.pendingAmount ?? 0).toFixed(2);
                  setAllocMap(next);
                }}
              >
                Auto-Fill All Due
              </ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setAllocMap({})}>Clear</ErpButton>
            </div>
          </div>

          {openBillsQ.isLoading ? <p className="erp-fg-neutral m-0">Loading open bills...</p> : null}
          {!partyId ? <p className="erp-fg-neutral m-0">Select a party to view open bills.</p> : null}
          {partyId && !openBillsQ.isLoading && bills.length === 0 ? <p className="erp-fg-neutral m-0">No pending bills found for this party.</p> : null}

          <div className="space-y-1.5 max-h-96 overflow-y-auto">
            {bills.map((b) => (
              <div key={b.documentId} className="erp-card p-2.5 grid grid-cols-1 sm:grid-cols-6 gap-2 items-center">
                <div className="sm:col-span-2">
                  <div className="flex items-center gap-1.5">
                    <span className="erp-mono font-bold erp-fg-primary">{b.invoiceNo}</span>
                    <ErpButton size="sm" roleVariant="ghost" icon="ledger" onClick={() => setPostingDoc({ type: documentType, no: b.invoiceNo })} />
                  </div>
                  <div className="erp-fg-neutral">Date: {formatBusinessDate(b.invoiceDate)} • Due: {formatBusinessDate(b.dueDate)}</div>
                </div>
                <div>Total: <strong className="erp-mono">{formatInr(b.totalAmount)}</strong></div>
                <div>Paid: <strong className="erp-mono erp-fg-primary">{formatInr(b.paidAmount)}</strong></div>
                <div>Pending: <strong className="erp-mono erp-fg-danger">{formatInr(b.pendingAmount)}</strong></div>
                <ErpInput
                  type="number"
                  step="0.01"
                  min="0"
                  max={Number(b.pendingAmount ?? 0).toFixed(2)}
                  placeholder="Allocate ₹"
                  value={allocMap[b.documentId] ?? ''}
                  onChange={(e) => setAllocMap((p) => ({ ...p, [b.documentId]: e.target.value }))}
                />
              </div>
            ))}
          </div>
        </div>

        <FormField label="Notes" icon="edit" htmlFor="mb-notes">
          <ErpTextarea id="mb-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </FormField>

        <div className="flex justify-end gap-2">
          <ErpButton roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
          <ErpButton type="submit" roleVariant="save" icon="save" disabled={allocateMut.isPending || totalAllocated <= 0}>
            {allocateMut.isPending ? 'Posting...' : `Post Receipt (${formatInr(totalAllocated)})`}
          </ErpButton>
        </div>
      </form>
      {postingDoc ? <PostingFlowModal open docType={postingDoc.type} docNo={postingDoc.no} onClose={() => setPostingDoc(null)} /> : null}
    </ModalFrame>
  );
}
