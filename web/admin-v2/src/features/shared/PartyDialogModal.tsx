import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpInput,
  ErpTextarea,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useToast } from '../../components/erp/ToastProvider';
import { apiRequest } from '../../core/api/httpClient';
import type { MasterPartyDto } from '../../core/api/salesTypes';
import { validateGstin } from '../../core/validation/gstin';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_CHAR_RE = /^[0-9+()\-\s]{7,18}$/;

interface GstPortalProfileDto {
  gstin?: string;
  legalName?: string;
  tradeName?: string;
  address?: string;
  status?: string;
  stateCode?: string;
  isValid?: boolean;
}

// eslint-disable-next-line react-refresh/only-export-components
export function normalizeAndValidatePhone(raw: string): { normalized: string; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { normalized: '', error: 'Phone / Mobile is required.' };
  if (!PHONE_CHAR_RE.test(trimmed)) {
    return { normalized: trimmed, error: 'Phone may contain only digits, +, (), -, and spaces (7–18 chars).' };
  }
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (digits.length === 11 && /^[6-9]/.test(digits)) {
    return { normalized: trimmed, error: 'Invalid 11-digit mobile number.' };
  }
  if (digits.length < 10 || digits.length > 15) {
    return { normalized: trimmed, error: 'Phone must contain 10 to 15 digits.' };
  }
  return { normalized: trimmed, error: null };
}

export interface PartyDialogModalProps {
  open: boolean;
  partyType: 'CUSTOMER' | 'SUPPLIER';
  initialMode: 'CREATE' | 'EDIT' | 'VIEW';
  party: Partial<MasterPartyDto> | null;
  canEdit?: boolean;
  onClose: () => void;
  onSaved: (saved: MasterPartyDto) => void;
  onOpenAudit?: (party: MasterPartyDto) => void;
}

export function PartyDialogModal({
  open,
  partyType,
  initialMode,
  party,
  canEdit = true,
  onClose,
  onSaved,
  onOpenAudit,
}: PartyDialogModalProps) {
  const isCustomer = partyType === 'CUSTOMER';
  const label = isCustomer ? 'Customer' : 'Supplier';

  const [mode, setMode] = useState<'CREATE' | 'EDIT' | 'VIEW'>(initialMode);
  const [form, setForm] = useState<MasterPartyDto>({
    partyType,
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
  });
  const [skipGstin, setSkipGstin] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [gstInfo, setGstInfo] = useState<string>('');
  const [gstLoading, setGstLoading] = useState(false);
  const [gstDiffPrompt, setGstDiffPrompt] = useState<{
    nameToApply: string;
    addrToApply: string;
    legalSummary: string;
    stateLabel: string;
    diffs: string[];
  } | null>(null);
  const [mcStagedMsg, setMcStagedMsg] = useState<string | null>(null);
  const [conflictPrompt, setConflictPrompt] = useState(false);
  const lastLookedUpRef = useRef('');
  const originalEnquiryOnlyRef = useRef(false);

  const { pushToast } = useToast();
  const qc = useQueryClient();

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setErrors({});
    setGstInfo('');
    setGstDiffPrompt(null);
    setMcStagedMsg(null);
    setConflictPrompt(false);
    lastLookedUpRef.current = '';

    const isCreate = initialMode === 'CREATE' || !party?.id;
    const base: MasterPartyDto = {
      id: isCreate ? undefined : party?.id,
      partyType,
      partyCode: party?.partyCode ?? '',
      name: party?.name ?? '',
      contactPerson: party?.contactPerson ?? '',
      phone: party?.phone ?? '',
      email: party?.email ?? '',
      gstin: (party?.gstin ?? '').toUpperCase(),
      address: party?.address ?? '',
      openingBalance: Number(party?.openingBalance ?? 0),
      active: party?.active !== false,
      rowVersion: party?.rowVersion ?? 0,
      creditLimit: party?.creditLimit ?? null,
      enquiryOnly: Boolean(party?.enquiryOnly),
    };
    originalEnquiryOnlyRef.current = Boolean(party?.enquiryOnly);
    setForm(base);
    setSkipGstin(!isCreate && !base.gstin.trim());

    if (isCreate) {
      void apiRequest<{ code?: string }>(`/api/master/parties/next-code?type=${partyType}`)
        .then((res) => {
          if (res.data?.code) {
            setForm((prev) => (prev.id ? prev : { ...prev, partyCode: res.data.code ?? '' }));
          }
        })
        .catch(() => undefined);
    }
  }, [open, initialMode, party, partyType]);

  const viewOnly = mode === 'VIEW';
  const isEditing = mode === 'EDIT' && Boolean(form.id);
  const gstCheck = form.gstin.trim() ? validateGstin(form.gstin) : null;

  const setField = <K extends keyof MasterPartyDto>(key: K, val: MasterPartyDto[K]) => {
    setForm((prev) => ({ ...prev, [key]: val }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      return Object.fromEntries(Object.entries(prev).filter(([k]) => k !== key));
    });
  };

  const applyGstAutoFill = (nameToApply: string, addrToApply: string, legalSummary: string, stateLabel: string) => {
    if (nameToApply) setField('name', nameToApply);
    if (addrToApply) setField('address', addrToApply);
    setGstInfo(`Auto-updated from GSTIN • ${legalSummary ? `${legalSummary} • ` : ''}${stateLabel}`);
  };

  const runGstinLookup = async (autoTriggered = false) => {
    if (viewOnly) return;
    const raw = form.gstin.trim().toUpperCase();
    if (!raw) {
      if (!autoTriggered) setErrors((p) => ({ ...p, gstin: 'Enter a 15-character GSTIN to auto-fill.' }));
      return;
    }
    const v = validateGstin(raw);
    if (!v.valid) {
      if (!autoTriggered) setErrors((p) => ({ ...p, gstin: v.error ?? 'Invalid GSTIN.' }));
      return;
    }
    if (autoTriggered && lastLookedUpRef.current === raw) return;
    lastLookedUpRef.current = raw;
    setGstLoading(true);
    try {
      const res = await apiRequest<GstPortalProfileDto>('/api/tally-automation/clients/verify-gstin', {
        method: 'POST',
        body: { gstin: raw },
      });
      const resolved = res.data;
      const stateLabel = `${v.stateName ?? ''} (${v.stateCode ?? ''}) • ${v.entityDescription ?? ''}`;
      if (resolved?.isValid) {
        const nameToApply = (resolved.tradeName ?? '').trim() || (resolved.legalName ?? '').trim();
        const legalSummary = (resolved.legalName ?? '').trim() || nameToApply;
        const addrToApply = (resolved.address ?? '').trim();
        const nameDiffers = isEditing && nameToApply && form.name.trim() && form.name.trim().toLowerCase() !== nameToApply.toLowerCase();
        const addrDiffers = isEditing && addrToApply && form.address.trim() && form.address.trim().toLowerCase() !== addrToApply.toLowerCase();
        if (nameDiffers || addrDiffers) {
          const diffs: string[] = [];
          if (nameDiffers) diffs.push(`Name: "${form.name.trim()}" → "${nameToApply}"`);
          if (addrDiffers) diffs.push(`Address: "${form.address.trim()}" → "${addrToApply}"`);
          setGstDiffPrompt({ nameToApply, addrToApply, legalSummary, stateLabel, diffs });
        } else {
          applyGstAutoFill(nameToApply, addrToApply, legalSummary, stateLabel);
        }
      } else {
        setGstInfo(`Checksum valid • ${stateLabel} — No saved/external GSTIN record found; enter Legal Name & Address manually.`);
      }
    } catch (err) {
      if (!autoTriggered) {
        pushToast({ tone: 'warning', title: 'GSTIN Lookup Unavailable', body: err instanceof Error ? err.message : 'Unable to query GST portal.' });
      }
    } finally {
      setGstLoading(false);
    }
  };

  const validateAll = (): boolean => {
    const next: Record<string, string> = {};
    if (!form.name.trim()) next.name = `${label} name is required.`;
    const ph = normalizeAndValidatePhone(form.phone);
    if (ph.error) next.phone = ph.error;
    const emailTrim = form.email.trim();
    if (!isCustomer && !emailTrim) {
      next.email = 'Official email address is required for suppliers.';
    } else if (emailTrim && !EMAIL_RE.test(emailTrim)) {
      next.email = 'Enter a valid email address.';
    }
    const cleanGstin = form.gstin.trim().toUpperCase();
    const gstRequired = isCustomer && !skipGstin && !form.enquiryOnly;
    if (gstRequired && !cleanGstin) {
      next.gstin = 'GSTIN is required (or enable Skip GSTIN).';
    } else if (cleanGstin) {
      const check = validateGstin(cleanGstin);
      if (!check.valid) next.gstin = check.error ?? 'Enter a valid 15-character GSTIN.';
    }
    if (!form.address.trim()) next.address = 'Complete registered address is required.';
    if (!isEditing && !Number.isFinite(Number(form.openingBalance))) {
      next.openingBalance = 'Opening balance must be a valid number.';
    }
    if (isCustomer && form.creditLimit !== null && form.creditLimit !== undefined) {
      if (!Number.isFinite(Number(form.creditLimit)) || Number(form.creditLimit) < 0) {
        next.creditLimit = 'Credit limit cannot be negative.';
      }
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const saveMut = useMutation({
    mutationFn: async () => {
      const cleanGstin = form.gstin.trim().toUpperCase();
      const payload: MasterPartyDto = {
        id: isEditing ? form.id : undefined,
        partyType,
        partyCode: isEditing ? form.partyCode.trim() : '',
        name: form.name.trim(),
        contactPerson: form.contactPerson.trim(),
        phone: normalizeAndValidatePhone(form.phone).normalized,
        email: form.email.trim(),
        gstin: cleanGstin,
        address: form.address.trim(),
        openingBalance: Number(form.openingBalance ?? 0),
        active: form.active !== false,
        rowVersion: form.rowVersion ?? 0,
        creditLimit: isCustomer ? (form.creditLimit === null || form.creditLimit === undefined ? null : Number(form.creditLimit)) : null,
        enquiryOnly: isCustomer ? Boolean(form.enquiryOnly) : false,
      };
      return apiRequest<MasterPartyDto>('/api/master/parties', {
        method: isEditing ? 'PUT' : 'POST',
        body: payload,
      });
    },
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['master', 'parties', partyType] });
      if (res.staged) {
        setMcStagedMsg(res.staged.userMessage || 'Submitted for Maker/Checker approval.');
        return;
      }
      pushToast({ tone: 'success', title: isEditing ? `${label} Updated` : `${label} Created`, body: res.data?.partyCode ?? form.name });
      onSaved(res.data ?? form);
      onClose();
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Unable to save record.';
      if (msg.toLowerCase().includes('changed by another user') || msg.toLowerCase().includes('rowversion') || msg.toLowerCase().includes('conflict')) {
        setConflictPrompt(true);
      } else {
        pushToast({ tone: 'danger', title: 'Save Failed', body: msg });
      }
    },
  });

  const handleSubmit = (e?: FormEvent) => {
    e?.preventDefault();
    if (viewOnly || saveMut.isPending) return;
    if (!validateAll()) return;
    saveMut.mutate();
  };

  const reloadLatestKeepingEdits = async () => {
    try {
      const list = (await apiRequest<MasterPartyDto[]>(`/api/master/parties?type=${partyType}`)).data ?? [];
      const fresh = list.find((x) => (form.id != null && x.id === form.id) || (form.partyCode && x.partyCode === form.partyCode));
      if (fresh) {
        setForm((prev) => ({ ...prev, id: fresh.id, rowVersion: fresh.rowVersion }));
        setConflictPrompt(false);
        pushToast({ tone: 'info', title: 'Reloaded Latest Version', body: 'Your edits are preserved. Click Update to save.' });
      } else {
        pushToast({ tone: 'danger', title: 'Reload Failed', body: 'Record could not be found on server.' });
      }
    } catch (err) {
      pushToast({ tone: 'danger', title: 'Reload Failed', body: err instanceof Error ? err.message : 'Error' });
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F4' && !viewOnly) {
        e.preventDefault();
        void runGstinLookup(false);
      } else if (((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 's' || e.key === 'Enter')) || (e.altKey && e.key.toLowerCase() === 's') || e.key === 'F10') {
        if (!viewOnly) {
          e.preventDefault();
          handleSubmit();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const title = viewOnly
    ? `${label} Specification & Master Details`
    : isEditing
      ? `Edit ${label} Specification`
      : `Add ${label} Specification`;
  const badgeText = viewOnly
    ? `VIEW ${partyType}${form.partyCode ? ` (${form.partyCode})` : ''}`
    : isEditing
      ? `EDIT ${partyType}${form.partyCode ? ` (${form.partyCode})` : ''}`
      : `NEW ${partyType} DRAFT`;

  return (
    <>
      <ModalFrame
        open={open}
        size="lg"
        title={title}
        subtitle={`1:1 Jasvi-Desktop ${label} master form • [Ctrl+S]/[F10] Save • [F4] Auto-Fill GSTIN • [Esc] Cancel`}
        icon={isCustomer ? 'customer' : 'supplier'}
        onClose={onClose}
      >
        <form className="space-y-3 text-xs" onSubmit={handleSubmit}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusBadge status={badgeText} tone={viewOnly ? 'info' : isEditing ? 'warning' : 'success'} />
            {!viewOnly ? (
              <span className="erp-fg-neutral">Enter a 15-character GSTIN to auto-fill legal name &amp; registered address.</span>
            ) : null}
          </div>

          <div className="erp-card p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-1.5">
              <strong className="erp-fg-primary">1. Statutory Taxation &amp; Fast-Track Identity</strong>
              {!viewOnly ? (
                <ErpToggleSwitch
                  id="pd-skip-gst"
                  checked={skipGstin}
                  onChange={(next) => {
                    setSkipGstin(next);
                    if (next) setErrors((p) => { const n = { ...p }; delete n.gstin; return n; });
                  }}
                  label={skipGstin ? 'Skip GSTIN: ON (Unregistered)' : 'Skip GSTIN: OFF'}
                  tone="warning"
                />
              ) : null}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
              <div className="sm:col-span-2 space-y-1">
                <FormField
                  label="GSTIN"
                  icon="tax"
                  required={isCustomer && !skipGstin && !form.enquiryOnly}
                  htmlFor="pd-gstin"
                  error={errors.gstin}
                >
                  <div className="flex gap-2">
                    <ErpInput
                      id="pd-gstin"
                      readOnly={viewOnly}
                      maxLength={15}
                      placeholder="e.g. 24ABCDE1234F1Z5"
                      value={form.gstin}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setField('gstin', val);
                        if (val.trim().length === 15 && validateGstin(val).valid && !viewOnly) {
                          void runGstinLookup(true);
                        }
                      }}
                      onBlur={() => {
                        if (form.gstin.trim().length === 15 && !viewOnly) void runGstinLookup(true);
                      }}
                    />
                    {!viewOnly ? (
                      <ErpButton
                        size="sm"
                        roleVariant="primary"
                        icon="search"
                        disabled={gstLoading}
                        onClick={() => void runGstinLookup(false)}
                      >
                        {gstLoading ? 'Checking...' : 'Auto-Fill'}
                      </ErpButton>
                    ) : null}
                  </div>
                </FormField>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="erp-mono erp-fg-neutral">{form.gstin.trim().length}/15 chars</span>
                  {gstCheck ? (
                    <StatusBadge
                      status={gstCheck.valid ? `${gstCheck.stateName} (${gstCheck.stateCode}) • ${gstCheck.entityDescription} • PAN ${gstCheck.pan}` : (gstCheck.error ?? 'Invalid GSTIN')}
                      tone={gstCheck.valid ? 'success' : 'danger'}
                    />
                  ) : null}
                </div>
                {gstInfo ? <div className="erp-fg-success font-semibold">{gstInfo}</div> : null}
              </div>
              <FormField label={`${label} Code`} icon="tag" htmlFor="pd-code">
                <ErpInput id="pd-code" value={form.partyCode || '(auto-assigned on save)'} readOnly disabled />
              </FormField>
            </div>
          </div>

          <div className="erp-card p-3 space-y-2.5">
            <div className="border-b pb-1.5">
              <strong className="erp-fg-indigo">2. Legal Identity &amp; Contact Personnel</strong>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label="Legal / Trade Name" icon={isCustomer ? 'customer' : 'supplier'} required htmlFor="pd-name" error={errors.name}>
                <ErpInput id="pd-name" readOnly={viewOnly} value={form.name} onChange={(e) => setField('name', e.target.value)} />
              </FormField>
              <FormField label="Primary Contact Person" icon="customer" htmlFor="pd-cp">
                <ErpInput id="pd-cp" readOnly={viewOnly} value={form.contactPerson} onChange={(e) => setField('contactPerson', e.target.value)} />
              </FormField>
              <FormField label="Phone / Mobile" icon="phone" required htmlFor="pd-phone" error={errors.phone}>
                <ErpInput id="pd-phone" readOnly={viewOnly} placeholder="10-digit mobile or landline" value={form.phone} onChange={(e) => setField('phone', e.target.value)} />
              </FormField>
              <FormField label="Official Email Address" icon="email" required={!isCustomer} htmlFor="pd-email" error={errors.email}>
                <ErpInput id="pd-email" type="email" readOnly={viewOnly} value={form.email} onChange={(e) => setField('email', e.target.value)} />
              </FormField>
            </div>
          </div>

          <div className="erp-card p-3 space-y-2.5">
            <div className="border-b pb-1.5">
              <strong className="erp-fg-teal">3. Registered Address &amp; Financial Balances</strong>
            </div>
            <FormField label="Complete Registered Address" icon="folder" required htmlFor="pd-addr" error={errors.address}>
              <ErpTextarea id="pd-addr" rows={3} readOnly={viewOnly} value={form.address} onChange={(e) => setField('address', e.target.value)} />
            </FormField>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField label={isEditing ? 'Opening Ledger Balance (₹) — Locked' : 'Opening Ledger Balance (₹)'} icon="wallet" htmlFor="pd-ob" error={errors.openingBalance}>
                <ErpInput
                  id="pd-ob"
                  type="number"
                  step="0.01"
                  readOnly={viewOnly || isEditing}
                  disabled={isEditing}
                  value={String(form.openingBalance ?? 0)}
                  onChange={(e) => setField('openingBalance', Number(e.target.value) || 0)}
                />
              </FormField>
              {isCustomer ? (
                <FormField label="Credit Limit (₹ — blank = company default)" icon="amount" htmlFor="pd-cl" error={errors.creditLimit}>
                  <ErpInput
                    id="pd-cl"
                    type="number"
                    step="0.01"
                    min="0"
                    readOnly={viewOnly}
                    value={form.creditLimit != null ? String(form.creditLimit) : ''}
                    onChange={(e) => setField('creditLimit', e.target.value === '' ? null : Number(e.target.value))}
                  />
                </FormField>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-6 pt-1">
              <ErpToggleSwitch
                id="pd-active"
                disabled={viewOnly}
                checked={form.active !== false}
                onChange={(next) => setField('active', next)}
                label="Active in transactions"
                description="Inactive parties remain in history but are blocked from new orders."
                tone="success"
              />
              {isCustomer ? (
                <ErpToggleSwitch
                  id="pd-enq"
                  disabled={viewOnly || !isEditing || Boolean(form.gstin.trim()) || !originalEnquiryOnlyRef.current}
                  checked={Boolean(form.enquiryOnly)}
                  onChange={(next) => setField('enquiryOnly', next)}
                  label={form.enquiryOnly ? 'Enquiry Profile: ON (Blocked)' : 'Enquiry Profile: OFF'}
                  description="Auto-flagged enquiry records clear automatically when a valid GSTIN is added."
                  tone="warning"
                />
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div>
              {viewOnly && form.id && onOpenAudit ? (
                <ErpButton size="sm" roleVariant="secondary" icon="audit" onClick={() => onOpenAudit(form)}>
                  Audit Trail
                </ErpButton>
              ) : null}
            </div>
            <div className="flex gap-2">
              <ErpButton roleVariant="ghost" onClick={onClose}>{viewOnly ? 'Close' : 'Cancel'}</ErpButton>
              {viewOnly && canEdit ? (
                <ErpButton roleVariant="edit" icon="edit" onClick={() => setMode('EDIT')}>
                  Edit {label}
                </ErpButton>
              ) : !viewOnly ? (
                <ErpButton type="submit" roleVariant="save" icon="save" disabled={saveMut.isPending}>
                  {saveMut.isPending ? 'Saving...' : isEditing ? `Update ${label}` : `Save ${label}`}
                </ErpButton>
              ) : null}
            </div>
          </div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(gstDiffPrompt)} title="GSTIN Details Differ" icon="warning" onClose={() => setGstDiffPrompt(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Fetched GSTIN details differ from this {label.toLowerCase()}&apos;s saved values:</p>
          <ul className="m-0 pl-4 space-y-1">
            {(gstDiffPrompt?.diffs ?? []).map((d) => <li key={d}>{d}</li>)}
          </ul>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setGstDiffPrompt(null)}>Keep Existing</ErpButton>
            <ErpButton
              roleVariant="warning"
              onClick={() => {
                if (gstDiffPrompt) applyGstAutoFill(gstDiffPrompt.nameToApply, gstDiffPrompt.addrToApply, gstDiffPrompt.legalSummary, gstDiffPrompt.stateLabel);
                setGstDiffPrompt(null);
              }}
            >
              Replace with GSTIN Record
            </ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={conflictPrompt} title="Concurrent Edit Detected" icon="warning" onClose={() => setConflictPrompt(false)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">This {label.toLowerCase()} record was modified by another user. Reload the latest version while keeping your edits?</p>
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConflictPrompt(false)}>Cancel</ErpButton>
            <ErpButton roleVariant="warning" icon="refresh" onClick={() => void reloadLatestKeepingEdits()}>Reload Latest &amp; Keep Edits</ErpButton>
          </div>
        </div>
      </ModalFrame>

      <ModalFrame open={Boolean(mcStagedMsg)} title="Submitted for Maker / Checker Approval" icon="approve" onClose={() => { setMcStagedMsg(null); onClose(); }}>
        <div className="space-y-3 text-xs">
          <p className="m-0">{mcStagedMsg}</p>
          <div className="flex justify-end">
            <ErpButton roleVariant="primary" onClick={() => { setMcStagedMsg(null); onClose(); }}>OK</ErpButton>
          </div>
        </div>
      </ModalFrame>
    </>
  );
}
