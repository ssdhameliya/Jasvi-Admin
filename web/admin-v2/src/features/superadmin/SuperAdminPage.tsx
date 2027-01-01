import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ActionMenu, type ActionMenuItem } from '../../components/erp/ActionMenu';
import {
  ErpButton,
  ErpDatePicker,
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
import { apiRequest, downloadAuthenticatedFile, fetchAuthenticatedBlob } from '../../core/api/httpClient';
import { triggerCsvDownload, triggerXlsxDownload } from '../../core/export/exportCsv';
import { openPrintableRegisterPdf, recordDownloadTransfer } from '../../core/export/exportRegister';
import {
  formatMachineId,
  formatWorkDuration,
  parseFeatureSet,
  type ClientUserActivityRow,
  type CommercialSettingsDto,
  type CompanyWorkstationsDto,
  type MonthlyTelemetryRow,
  type RegistryClientRow,
  type RegistryLeadRow,
  type RegistryPlanRow,
  type RegistryStatsDto,
  type RemoteAccessStatusDto,
  type ServerTelemetryDto,
  type UserDailySessionRow,
} from '../../core/api/superAdminTypes';
import { useAuth, PERMISSION_MODULES } from '../../core/auth/permissions';
import { formatBusinessDate, formatBusinessDateTime, formatInr, todayBusinessIso } from '../../core/clock/businessClock';
import { CompanyWorkstationsModal } from './CompanyWorkstationsModal';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import {
  ClientActionHubModal,
  LeadActionHubModal,
  LinkTemplatesModal,
  PlanActionHubModal,
} from './ClientRegistryHubs';
import { ModuleTogglePanel } from './ModuleTogglePanel';

export type SaViewKey = 'CLIENTS' | 'REMOTE' | 'TELEMETRY';
type RegistryTab = 'CLIENTS' | 'LEADS' | 'PLANS';

function fmtBytes(bytes?: number): string {
  const b = Number(bytes ?? 0);
  if (b <= 0) return '—';
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function remainingDaysFromIso(validUntil?: string): number {
  if (!validUntil) return 365;
  const target = new Date(`${validUntil.slice(0, 10)}T00:00:00`).getTime();
  if (!Number.isFinite(target)) return 365;
  const diff = Math.ceil((target - Date.now()) / 86_400_000);
  return diff > 0 ? diff : 1;
}

function openExternal(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

function buildWaUrl(phone: string | undefined, message: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  const withCc = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${withCc}?text=${encodeURIComponent(message)}`;
}

function triggerJsonDownload(fileName: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function SuperAdminPage({ initialView = 'CLIENTS' }: { initialView?: SaViewKey }) {
  const [view, setView] = useState<SaViewKey>(initialView);
  const [tab, setTab] = useState<RegistryTab>('CLIENTS');
  const [clientSearch, setClientSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modeFilter, setModeFilter] = useState('');
  const [leadSearch, setLeadSearch] = useState('');
  const [leadStatus, setLeadStatus] = useState('');

  // Action Hubs
  const [hubClient, setHubClient] = useState<RegistryClientRow | null>(null);
  const [hubLead, setHubLead] = useState<RegistryLeadRow | null>(null);
  const [hubPlan, setHubPlan] = useState<RegistryPlanRow | null>(null);

  // Modals
  const [clientForm, setClientForm] = useState<Record<string, string | number | boolean> | null>(null);
  const [clientFeatures, setClientFeatures] = useState<string[]>([]);
  const [renewTarget, setRenewTarget] = useState<RegistryClientRow | null>(null);
  const [renewDays, setRenewDays] = useState('365');
  const [renewUtr, setRenewUtr] = useState('');
  const [renewAmount, setRenewAmount] = useState('');
  const [urlTarget, setUrlTarget] = useState<RegistryClientRow | null>(null);
  const [urlVal, setUrlVal] = useState('');
  const [urlPinned, setUrlPinned] = useState(false);
  const [notifyAdmin, setNotifyAdmin] = useState(true);
  const [confirmOp, setConfirmOp] = useState<{ kind: 'REVOKE' | 'DELETE'; client: RegistryClientRow } | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [simpleConfirm, setSimpleConfirm] = useState<{ title: string; message: string; confirmLabel?: string; onConfirm: () => void } | null>(null);
  const [wsTarget, setWsTarget] = useState<RegistryClientRow | null>(null);
  const [usersTarget, setUsersTarget] = useState<RegistryClientRow | null>(null);
  const [userViewMode, setUserViewMode] = useState<'SUMMARY' | 'DAILY'>('SUMMARY');
  const [userFrom, setUserFrom] = useState(todayBusinessIso());
  const [userTo, setUserTo] = useState(todayBusinessIso());
  const [sessionUser, setSessionUser] = useState<string | null>(null);
  const [monthlyArchiveOpen, setMonthlyArchiveOpen] = useState(false);
  const [adminTarget, setAdminTarget] = useState<RegistryClientRow | null>(null);
  const [adminForm, setAdminForm] = useState({ fullName: '', email: '', phone: '', username: '' });
  const [adminCreds, setAdminCreds] = useState<{ username: string; tempPassword: string; message?: string } | null>(null);
  const [templateClient, setTemplateClient] = useState<RegistryClientRow | null>(null);
  const [approveLead, setApproveLead] = useState<RegistryLeadRow | null>(null);
  const [approveTier, setApproveTier] = useState('ENTERPRISE');
  const [approveDays, setApproveDays] = useState('365');
  const [rejectLead, setRejectLead] = useState<RegistryLeadRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [planForm, setPlanForm] = useState<RegistryPlanRow | null>(null);
  const [planReadOnly, setPlanReadOnly] = useState(false);
  const [planFeatures, setPlanFeatures] = useState<string[]>([]);
  const [commOpen, setCommOpen] = useState(false);
  const [workstationsOpen, setWorkstationsOpen] = useState(false);
  const [commForm, setCommForm] = useState<CommercialSettingsDto & { signingPrivateKey?: string; pqcSigningPrivateKey?: string }>({});
  const [qrBlobUrl, setQrBlobUrl] = useState('');

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { isSuperAdmin, isAdmin } = useAuth();
  const { pending, consumeForView, openDeepLink } = useDeepLink();

  useEffect(() => {
    const dl = consumeForView('superadmin');
    if (!dl?.reference) return;
    setTab('CLIENTS');
    setClientSearch(dl.reference);
  }, [pending, consumeForView]);

  const statsQ = useQuery({
    queryKey: ['license', 'registry', 'stats'],
    enabled: view === 'CLIENTS' && isSuperAdmin,
    queryFn: async ({ signal }) => (await apiRequest<RegistryStatsDto>('/api/license/registry/stats', { signal })).data,
  });

  const clientsQ = useQuery({
    queryKey: ['license', 'registry', 'clients', clientSearch, statusFilter],
    enabled: view === 'CLIENTS' && isSuperAdmin,
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (clientSearch.trim()) p.set('q', clientSearch.trim());
      if (statusFilter) p.set('status', statusFilter);
      const res = await apiRequest<RegistryClientRow[]>(`/api/license/registry/clients${p.toString() ? `?${p.toString()}` : ''}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const leadsQ = useQuery({
    queryKey: ['license', 'registry', 'leads'],
    enabled: view === 'CLIENTS' && isSuperAdmin,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<RegistryLeadRow[]>('/api/license/registry/leads', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const plansQ = useQuery({
    queryKey: ['license', 'registry', 'plans'],
    enabled: view === 'CLIENTS' && isSuperAdmin,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<RegistryPlanRow[]>('/api/license/registry/plans', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const commQ = useQuery({
    queryKey: ['license', 'registry', 'commercial'],
    enabled: view === 'CLIENTS' && isSuperAdmin,
    queryFn: async ({ signal }) => {
      const d = (await apiRequest<CommercialSettingsDto>('/api/license/registry/commercial-settings', { signal })).data ?? {};
      setCommForm((prev) => ({ ...d, signingPrivateKey: prev.signingPrivateKey ?? '', pqcSigningPrivateKey: prev.pqcSigningPrivateKey ?? '' }));
      return d;
    },
  });

  const wsQ = useQuery({
    queryKey: ['license', 'company', 'workstations', wsTarget?.company_code],
    enabled: Boolean(wsTarget?.company_code),
    queryFn: async ({ signal }) =>
      (await apiRequest<CompanyWorkstationsDto>(`/api/license/company/workstations?companyCode=${encodeURIComponent(wsTarget?.company_code ?? '')}`, { signal })).data,
  });

  const usersQ = useQuery({
    queryKey: ['license', 'registry', 'users', usersTarget?.machine_id, userViewMode, userFrom, userTo],
    enabled: Boolean(usersTarget?.machine_id),
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams({ viewMode: userViewMode });
      if (userFrom) p.set('from', userFrom);
      if (userTo) p.set('to', userTo);
      const res = await apiRequest<ClientUserActivityRow[]>(`/api/license/registry/clients/${encodeURIComponent(usersTarget?.machine_id ?? '')}/users?${p.toString()}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const userHistoryQ = useQuery({
    queryKey: ['license', 'registry', 'users', 'history', usersTarget?.machine_id, sessionUser, userFrom, userTo],
    enabled: Boolean(usersTarget?.machine_id && sessionUser),
    queryFn: async ({ signal }) => {
      const p = new URLSearchParams();
      if (userFrom) p.set('from', userFrom);
      if (userTo) p.set('to', userTo);
      const res = await apiRequest<UserDailySessionRow[]>(`/api/license/registry/clients/${encodeURIComponent(usersTarget?.machine_id ?? '')}/users/${encodeURIComponent(sessionUser ?? '')}/history?${p.toString()}`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const monthlyQ = useQuery({
    queryKey: ['license', 'registry', 'monthly', usersTarget?.machine_id],
    enabled: Boolean(usersTarget?.machine_id && monthlyArchiveOpen),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<MonthlyTelemetryRow[]>(`/api/license/registry/clients/${encodeURIComponent(usersTarget?.machine_id ?? '')}/monthly-summary`, { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const remoteQ = useQuery({
    queryKey: ['remote-access', 'status'],
    enabled: view === 'REMOTE' && (isSuperAdmin || isAdmin),
    refetchInterval: view === 'REMOTE' ? 3_000 : false,
    queryFn: async ({ signal }) => (await apiRequest<RemoteAccessStatusDto>('/api/remote-access/status', { signal })).data,
  });

  const liveTunnelUrl = remoteQ.data?.liveUrl || remoteQ.data?.url || '';
  useEffect(() => {
    if (view !== 'REMOTE' || !liveTunnelUrl) {
      setQrBlobUrl('');
      return;
    }
    let active = true;
    let createdUrl = '';
    void fetchAuthenticatedBlob('/api/remote-access/qr-image', 'tunnel-qr.png')
      .then((res) => {
        createdUrl = res.blobUrl;
        if (active) setQrBlobUrl(res.blobUrl);
        else URL.revokeObjectURL(res.blobUrl);
      })
      .catch(() => {
        if (active) setQrBlobUrl('');
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [view, liveTunnelUrl]);

  const telQ = useQuery({
    queryKey: ['system', 'telemetry'],
    enabled: view === 'TELEMETRY',
    refetchInterval: view === 'TELEMETRY' ? 15_000 : false,
    queryFn: async ({ signal }) => (await apiRequest<ServerTelemetryDto>('/api/system/telemetry', { signal })).data,
  });

  // ---- Mutations ----
  const postMut = useMutation({
    mutationFn: async ({ url, method = 'POST', body }: { url: string; method?: 'POST' | 'DELETE'; body?: unknown }) =>
      apiRequest<Record<string, unknown>>(url, { method, body }),
    onSuccess: (res) => {
      const d = res.data ?? {};
      const parts: string[] = [];
      if (typeof d.whatsappSent === 'boolean') parts.push(d.whatsappSent ? '✓ WhatsApp Sent' : `✗ WhatsApp Failed${d.whatsappError ? `: ${String(d.whatsappError)}` : ''}`);
      if (typeof d.emailSent === 'boolean') parts.push(d.emailSent ? '✓ Email Sent' : `✗ Email Failed${d.emailError ? `: ${String(d.emailError)}` : ''}`);
      const ok = d.success !== false;
      pushToast({
        tone: !ok || d.whatsappSent === false || d.emailSent === false ? 'warning' : 'success',
        title: String(d.message ?? (ok ? 'Action Completed' : 'Action Reported Warning')),
        body: parts.length ? parts.join(' | ') : undefined,
      });
      if (typeof d.createdAdminTempPassword === 'string' || typeof d.tempPassword === 'string') {
        const pw = String(d.createdAdminTempPassword ?? d.tempPassword);
        const un = String(d.createdAdminUsername ?? d.username ?? 'admin');
        setAdminCreds({ username: un, tempPassword: pw, message: typeof d.message === 'string' ? d.message : undefined });
      }
      void qc.invalidateQueries({ queryKey: ['license'] });
      void qc.invalidateQueries({ queryKey: ['remote-access'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveClientMut = useMutation({
    mutationFn: async () => {
      if (!clientForm) throw new Error('Missing form');
      if (!String(clientForm.companyName ?? '').trim()) throw new Error('Company Name is required.');
      if (!String(clientForm.machineId ?? '').trim()) throw new Error('Machine ID is required.');
      if (!String(clientForm.contactPerson ?? '').trim() || !String(clientForm.phone ?? '').trim() || !String(clientForm.email ?? '').trim()) {
        throw new Error('Contact Person, Phone, and Email are required.');
      }
      return apiRequest<Record<string, unknown>>('/api/license/registry/clients', {
        method: 'POST',
        body: { ...clientForm, features: clientFeatures.join(',') },
      });
    },
    onSuccess: (res) => {
      const d = res.data ?? {};
      pushToast({ tone: 'success', title: 'Client Saved & License Signed' });
      if (typeof d.createdAdminTempPassword === 'string' && d.createdAdminTempPassword) {
        setAdminCreds({
          username: String(d.createdAdminUsername ?? 'admin'),
          tempPassword: d.createdAdminTempPassword,
          message: 'Primary Company Admin created automatically.',
        });
      }
      setClientForm(null);
      void qc.invalidateQueries({ queryKey: ['license', 'registry'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const savePlanMut = useMutation({
    mutationFn: async () => {
      if (!planForm) throw new Error('Missing plan');
      return apiRequest('/api/license/registry/plans', {
        method: 'POST',
        body: {
          id: planForm.id,
          tierCode: planForm.tier_code,
          planName: planForm.plan_name,
          maxUsers: Math.max(1, Number(planForm.max_users ?? 5)),
          annualFee: Math.max(0, Number(planForm.annual_fee ?? 0)),
          validityDays: Math.max(1, Number(planForm.validity_days ?? 365)),
          features: planFeatures.join(','),
          displayOrder: Number(planForm.display_order ?? 1),
          isActive: planForm.is_active !== false,
        },
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Subscription Plan Saved' });
      setPlanForm(null);
      void qc.invalidateQueries({ queryKey: ['license', 'registry', 'plans'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Plan Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const plans = plansQ.data ?? [];
  const leads = useMemo(() => leadsQ.data ?? [], [leadsQ.data]);
  const pendingLeadsCount = leads.filter((l) => (l.status ?? 'PENDING').toUpperCase() === 'PENDING').length;

  const openEditClient = (c: RegistryClientRow) => {
    setHubClient(null);
    setClientFeatures(Array.from(parseFeatureSet(c.features)));
    setClientForm({
      id: c.id,
      companyName: c.company_name ?? '',
      companyCode: c.company_code ?? '',
      machineId: c.machine_id ?? '',
      contactPerson: c.contact_person ?? '',
      phone: c.phone ?? '',
      email: c.email ?? '',
      tier: c.tier ?? 'ENTERPRISE',
      maxUsers: Number(c.max_users ?? 5),
      annualFee: Number(c.annual_fee ?? 0),
      days: remainingDaysFromIso(c.valid_until),
      preserveValidity: true,
      isPurchased: Boolean(c.is_purchased),
      urlPinned: Boolean(c.url_pinned),
      remoteUrl: c.remote_url ?? '',
      allowedDeploymentModes: c.allowed_deployment_modes ?? 'ALL_MODES',
      notes: c.notes ?? '',
    });
  };

  const openNewClient = () => {
    const defPlan = plans[0];
    setClientFeatures(defPlan ? Array.from(parseFeatureSet(defPlan.features)) : [...PERMISSION_MODULES]);
    setClientForm({
      companyName: '',
      companyCode: '',
      machineId: '',
      contactPerson: '',
      phone: '',
      email: '',
      tier: defPlan?.tier_code ?? 'ENTERPRISE',
      maxUsers: Number(defPlan?.max_users ?? 5),
      annualFee: Number(defPlan?.annual_fee ?? 15000),
      days: Number(defPlan?.validity_days ?? 365),
      isPurchased: true,
      urlPinned: false,
      remoteUrl: '',
      allowedDeploymentModes: 'ALL_MODES',
      autoCreateAdmin: true,
      notes: '',
    });
  };

  const openEditPlan = (p: RegistryPlanRow, readOnly = false) => {
    setHubPlan(null);
    setPlanReadOnly(readOnly);
    setPlanFeatures(Array.from(parseFeatureSet(p.features)));
    setPlanForm({ ...p });
  };

  const handleDispatchWhatsApp = (c: RegistryClientRow) => {
    postMut.mutate({ url: `/api/license/registry/clients/${c.id}/dispatch-whatsapp` });
    if (c.phone && c.license_payload_enc) {
      void navigator.clipboard?.writeText(c.license_payload_enc);
      openExternal(buildWaUrl(c.phone, `Hello ${c.contact_person || c.company_name},\nYour Jasvi ERP (${c.tier}) license key is ready and valid until ${c.valid_until ?? ''}.`));
    }
  };

  const handleDeleteClient = (c: RegistryClientRow) => {
    if ((c.company_name ?? '').trim().toUpperCase() === 'JASVI INDUSTRIES') {
      pushToast({ tone: 'danger', title: 'Protected Host Client', body: 'JASVI INDUSTRIES primary host license cannot be deleted.' });
      return;
    }
    setHubClient(null);
    setConfirmOp({ kind: 'DELETE', client: c });
    setConfirmText('');
  };

  const handleExportJlic = (c: RegistryClientRow) => {
    const base = (c.company_code || c.company_name || 'license').replace(/[^a-zA-Z0-9_-]/g, '_');
    void downloadAuthenticatedFile(`/api/license/registry/download/${c.id}`, `${base}.jlic`);
    triggerJsonDownload(`${base}-license.json`, {
      companyName: c.company_name,
      companyCode: c.company_code,
      machineId: c.machine_id,
      tier: c.tier,
      maxUsers: c.max_users,
      validUntil: c.valid_until,
      licenseKey: c.license_payload_enc,
    });
  };

  const filteredClients = useMemo(() => {
    return (clientsQ.data ?? []).filter((c) => {
      if (!modeFilter) return true;
      if (modeFilter === 'SHARED_CLOUD') return Boolean(c.remote_url || Number(c.shared_machines_count ?? 0) > 0);
      return (c.allowed_deployment_modes || 'ALL_MODES') === modeFilter;
    });
  }, [clientsQ.data, modeFilter]);

  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return leads.filter((l) => {
      if (leadStatus && (l.status ?? '').toUpperCase() !== leadStatus) return false;
      if (!q) return true;
      return `${l.company_name ?? ''} ${l.machine_id ?? ''} ${l.contact_person ?? ''} ${l.phone ?? ''} ${l.utr_reference ?? ''}`.toLowerCase().includes(q);
    });
  }, [leads, leadSearch, leadStatus]);

  const clientCols = useMemo<ColumnDef<RegistryClientRow>[]>(() => [
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} tone={row.original.status === 'ACTIVE' ? 'success' : row.original.status === 'REVOKED' ? 'danger' : 'warning'} />,
      meta: { align: 'center' },
    },
    {
      id: 'company',
      header: 'Client Company',
      cell: ({ row }) => (
        <div>
          <div className="font-bold">{row.original.company_name || `Client #${row.original.id}`}</div>
          <div className="text-xs erp-mono erp-fg-neutral">Code: {row.original.company_code || 'PENDING'}</div>
        </div>
      ),
    },
    {
      id: 'purchased',
      header: 'Plan & License',
      cell: ({ row }) => (
        <StatusBadge
          status={`${row.original.tier || 'STANDARD'} • ${row.original.is_purchased ? 'Purchased' : 'Trial'}`}
          tone={row.original.is_purchased ? 'success' : 'warning'}
        />
      ),
      meta: { align: 'center' },
    },
    {
      id: 'topology',
      header: 'Mode & Machines',
      cell: ({ row }) => {
        const c = row.original;
        const m = (c.allowed_deployment_modes ?? 'ALL_MODES').toUpperCase();
        return (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => setWsTarget(c)}>
            <div className="flex flex-col items-center gap-0.5">
              <StatusBadge status={m === 'LOCAL_ONLY' ? 'LOCAL ONLY' : m === 'LAN_SHARED' ? 'LAN SHARED' : 'ALL MODES'} tone={m === 'LOCAL_ONLY' ? 'warning' : 'teal'} />
              <span className="text-xs erp-fg-neutral">L:{c.local_machines_count ?? 0} • S:{c.shared_machines_count ?? 0}</span>
            </div>
          </ErpButton>
        );
      },
      meta: { align: 'center' },
    },
    {
      accessorKey: 'machine_id',
      header: 'Primary Machine ID',
      cell: ({ row }) => <span className="erp-mono erp-fg-primary font-semibold">{formatMachineId(row.original.machine_id)}</span>,
    },
    {
      id: 'sharedUrl',
      header: 'Shared Base URL',
      cell: ({ row }) =>
        row.original.remote_url ? (
          <ErpButton size="sm" roleVariant="ghost" icon="link" onClick={() => openExternal(row.original.remote_url ?? '')}>
            <span className="erp-mono erp-fg-primary">{row.original.remote_url}</span>
          </ErpButton>
        ) : (
          <span className="erp-fg-neutral">No Tunnel</span>
        ),
    },
    {
      id: 'live',
      header: 'Live Telemetry',
      cell: ({ row }) => {
        const c = row.original;
        const online = Number(c.active_users_count ?? 0);
        return (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => setUsersTarget(c)}>
            <StatusBadge
              status={`${online} Online • ${c.active_machines_count ?? 0}/${c.max_users ?? 0} • ${formatWorkDuration(c.today_total_seconds)}`}
              tone={online > 0 ? 'success' : 'neutral'}
            />
          </ErpButton>
        );
      },
      meta: { align: 'center' },
    },
    {
      id: 'pendingStaff',
      header: 'Pending Staff',
      cell: ({ row }) => {
        const cnt = Number(row.original.pending_registrations_count ?? 0);
        return (
          <ErpButton size="sm" roleVariant="ghost" onClick={() => openDeepLink({ moduleKey: 'USER_ACCESS', reference: 'REGISTRATIONS', source: 'Client Registry' })}>
            <StatusBadge status={cnt > 0 ? `${cnt} Staff` : '0'} tone={cnt > 0 ? 'warning' : 'neutral'} />
          </ErpButton>
        );
      },
      meta: { align: 'center' },
    },
    {
      id: 'contact',
      header: 'Contact & Phone',
      cell: ({ row }) => (
        <div className="text-xs">
          <div className="font-semibold">{row.original.contact_person || '—'}</div>
          <div className="erp-mono erp-fg-teal">{row.original.phone || '—'}</div>
        </div>
      ),
    },
    {
      id: 'tierUsers',
      header: 'Tier & Users',
      cell: ({ row }) => (
        <div className="text-xs text-center">
          <div className="font-bold erp-fg-indigo">{row.original.tier || 'STANDARD'}</div>
          <div className="erp-mono erp-fg-neutral">{row.original.registered_users_count ?? 0}/{row.original.max_users ?? 0} Users</div>
        </div>
      ),
      meta: { align: 'center' },
    },
    { accessorKey: 'annual_fee', header: 'Annual Fee (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success font-semibold">{formatInr(Number(row.original.annual_fee ?? 0))}</span>, meta: { align: 'right' } },
    { accessorKey: 'valid_until', header: 'Valid Until', cell: ({ row }) => <span className="erp-mono">{row.original.valid_until ? formatBusinessDate(row.original.valid_until) : '—'}</span> },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const c = row.original;
        // Exact 1:1 Desktop ClientRegistryController.java:615-752 order, labels & semantic tones (19 items)
        const items: ActionMenuItem[] = [
          { id: 'usr', label: 'Inspect Live Users & Work Hours', icon: 'customer', tone: 'info', onSelect: () => setUsersTarget(c) },
          { id: 'ws', label: 'View All Machines & Mode (Local / Shared)', icon: 'layers', tone: 'indigo', onSelect: () => setWsTarget(c) },
          { id: 'perm', label: 'Open Permission Matrix (Company Admin)', icon: 'key', tone: 'purple', onSelect: () => openDeepLink({ moduleKey: 'USER_ACCESS', reference: c.company_code ?? '', source: 'Client Registry' }) },
          { id: 'adm', label: 'Create / View Company Admin', icon: 'userCheck', tone: 'info', onSelect: () => { setAdminTarget(c); setAdminForm({ fullName: c.contact_person ?? '', email: c.email ?? '', phone: c.phone ?? '', username: '' }); } },
          { id: 'url', label: 'Update Shared Base URL...', icon: 'link', tone: 'info', onSelect: () => { setUrlTarget(c); setUrlVal(c.remote_url ?? ''); setUrlPinned(Boolean(c.url_pinned)); setNotifyAdmin(true); } },
          { id: 'rel', label: 'Release Workstation Seat', icon: 'refresh', tone: 'info', onSelect: () => setSimpleConfirm({ title: 'Release Workstation Seat', message: `Release primary hardware seat ${formatMachineId(c.machine_id)} for ${c.company_name}?`, confirmLabel: 'Release Seat', onConfirm: () => { if (c.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(c.machine_id)}/release` }); } }) },
          { id: 'kick', label: 'Kick Active User Sessions', icon: 'delete', tone: 'pink', onSelect: () => setSimpleConfirm({ title: 'Kick Active Sessions', message: `Force sign-out all active sessions for ${c.company_name}?`, confirmLabel: 'Kick All', onConfirm: () => { if (c.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(c.machine_id)}/users/ALL/kick` }); } }) },
          { id: 'edit', label: 'Edit Plan & Module Access', icon: 'edit', tone: 'orange', onSelect: () => openEditClient(c) },
          { id: 'tpl', label: 'Link Document Templates', icon: 'view', tone: 'purple', onSelect: () => setTemplateClient(c) },
          { id: 'ren1', label: 'Renew (+1 Year)', icon: 'refresh', tone: 'info', onSelect: () => postMut.mutate({ url: `/api/license/registry/renew/${c.id}`, body: { days: 365, utrReference: '', amountPaid: Number(c.annual_fee ?? 0) } }) },
          { id: 'ren', label: 'Custom Renewal Days...', icon: 'calendar', tone: 'purple', onSelect: () => { setRenewTarget(c); setRenewDays('365'); setRenewUtr(''); setRenewAmount(String(c.annual_fee ?? 0)); } },
          { id: 'tok', label: 'Copy License Token', icon: 'duplicate', tone: 'info', onSelect: () => { if (c.license_payload_enc) { void navigator.clipboard?.writeText(c.license_payload_enc); pushToast({ tone: 'success', title: 'License token copied' }); } else { pushToast({ tone: 'warning', title: 'No signed token present' }); } } },
          { id: 'dl', label: 'Export .jlic File', icon: 'export', tone: 'info', onSelect: () => handleExportJlic(c) },
          { id: 'em', label: 'Send via Email', icon: 'email', tone: 'teal', onSelect: () => { if (!c.email) { pushToast({ tone: 'warning', title: 'Missing Email Address' }); return; } postMut.mutate({ url: `/api/license/registry/clients/${c.id}/dispatch-email` }); } },
          { id: 'wa', label: 'Send via WhatsApp', icon: 'whatsapp', tone: 'indigo', onSelect: () => handleDispatchWhatsApp(c) },
          { id: 'all', label: 'Multi-Channel Dispatch', icon: 'send', tone: 'teal', onSelect: () => postMut.mutate({ url: `/api/license/registry/clients/${c.id}/dispatch` }) },
          { id: 'testurl', label: 'Test Remote URL', icon: 'link', tone: 'info', onSelect: () => { if (!c.remote_url) { pushToast({ tone: 'warning', title: 'No Remote URL configured' }); return; } openExternal(c.remote_url); } },
          { id: 'rev', label: 'Revoke License', icon: 'delete', tone: 'danger', dividerBefore: true, onSelect: () => { setConfirmOp({ kind: 'REVOKE', client: c }); setConfirmText(''); } },
          { id: 'del', label: 'Delete Client...', icon: 'delete', tone: 'danger', onSelect: () => handleDeleteClient(c) },
        ];
        return <ActionMenu items={items} />;
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const leadCols = useMemo<ColumnDef<RegistryLeadRow>[]>(() => [
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} tone={row.original.status === 'APPROVED' ? 'success' : row.original.status === 'REJECTED' ? 'danger' : 'warning'} />, meta: { align: 'center' } },
    { accessorKey: 'company_name', header: 'Company Name', cell: ({ row }) => <span className="font-bold">{row.original.company_name || '—'}</span> },
    { accessorKey: 'contact_person', header: 'Contact Person' },
    { accessorKey: 'phone', header: 'Phone / WhatsApp', cell: ({ row }) => <span className="erp-mono erp-fg-teal">{row.original.phone || '—'}</span> },
    { accessorKey: 'machine_id', header: 'Machine Hardware ID', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{formatMachineId(row.original.machine_id)}</span> },
    { accessorKey: 'requested_tier', header: 'Requested Tier', cell: ({ row }) => <StatusBadge status={row.original.requested_tier || 'STANDARD'} tone="indigo" />, meta: { align: 'center' } },
    { accessorKey: 'utr_reference', header: 'Payment Ref', cell: ({ row }) => <span className="erp-mono">{row.original.utr_reference || '—'}</span> },
    { accessorKey: 'payment_amount', header: 'Amount', cell: ({ row }) => <span className="erp-mono">{formatInr(Number(row.original.payment_amount ?? 0))}</span>, meta: { align: 'right' } },
    { accessorKey: 'created_at', header: 'Requested At', cell: ({ row }) => formatBusinessDate(row.original.created_at) },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const l = row.original;
        const isPending = (l.status ?? 'PENDING').toUpperCase() === 'PENDING';
        return (
          <ActionMenu items={[
            { id: 'view', label: 'View Request Details', icon: 'view', tone: 'info', onSelect: () => setHubLead(l) },
            { id: 'app', label: 'Approve & Issue License', icon: 'approve', tone: 'success', disabled: !isPending, onSelect: () => { setApproveLead(l); setApproveTier(l.requested_tier || 'ENTERPRISE'); setApproveDays(String(l.requested_days || 365)); } },
            { id: 'rej', label: 'Reject Request', icon: 'delete', tone: 'pink', disabled: !isPending, onSelect: () => { setRejectLead(l); setRejectReason(''); } },
            { id: 'copy', label: 'Copy Machine Hardware ID', icon: 'duplicate', tone: 'info', onSelect: () => { const f = formatMachineId(l.machine_id); void navigator.clipboard?.writeText(f); pushToast({ tone: 'success', title: 'Machine ID Copied', body: f }); } },
            { id: 'wa', label: 'Send via WhatsApp', icon: 'whatsapp', tone: 'indigo', onSelect: () => openExternal(buildWaUrl(l.phone, `Hello ${l.contact_person || l.company_name}, regarding your Jasvi ERP license request (${l.requested_tier}).`)) },
            { id: 'em', label: 'Send via Email', icon: 'email', tone: 'teal', onSelect: () => { if (l.email) openExternal(`mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(`Jasvi ERP License Request — ${l.company_name ?? ''}`)}`); } },
            { id: 'del', label: 'Delete Request Lead', icon: 'delete', tone: 'danger', dividerBefore: true, onSelect: () => setSimpleConfirm({ title: 'Delete Request Lead', message: `Delete lead request for "${l.company_name}"?`, confirmLabel: 'Delete Lead', onConfirm: () => postMut.mutate({ url: `/api/license/registry/leads/${l.id}`, method: 'DELETE' }) }) },
          ]} />
        );
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const planCols = useMemo<ColumnDef<RegistryPlanRow & { id: number }>[]>(() => [
    { accessorKey: 'tier_code', header: 'Tier Code', cell: ({ row }) => <span className="erp-mono font-bold erp-fg-primary">{row.original.tier_code}</span> },
    { accessorKey: 'plan_name', header: 'Plan Name', cell: ({ row }) => <span className="font-bold">{row.original.plan_name}</span> },
    { accessorKey: 'annual_fee', header: 'Annual Price (₹)', cell: ({ row }) => <span className="erp-mono erp-fg-success">{formatInr(Number(row.original.annual_fee ?? 0))}</span>, meta: { align: 'right' } },
    { accessorKey: 'max_users', header: 'Max Users', meta: { align: 'center' } },
    { accessorKey: 'validity_days', header: 'Validity (Days)', meta: { align: 'center' } },
    {
      id: 'features',
      header: 'Features',
      cell: ({ row }) => (
        <ErpButton size="sm" roleVariant="ghost" onClick={() => openEditPlan(row.original, true)}>
          <span className="erp-mono erp-fg-purple font-bold">{parseFeatureSet(row.original.features).size} / {PERMISSION_MODULES.length} Modules</span>
        </ErpButton>
      ),
      meta: { align: 'center' },
    },
    { accessorKey: 'is_active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.is_active === false ? 'INACTIVE' : 'ACTIVE'} tone={row.original.is_active === false ? 'danger' : 'success'} />, meta: { align: 'center' } },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const p = row.original;
        const active = p.is_active !== false;
        return (
          <ActionMenu items={[
            { id: 'view', label: 'View Plan & Modules', icon: 'view', tone: 'info', onSelect: () => openEditPlan(p, true) },
            { id: 'edit', label: 'Edit Plan & Modules', icon: 'edit', tone: 'orange', onSelect: () => openEditPlan(p, false) },
            { id: 'clone', label: 'Duplicate / Clone Plan', icon: 'duplicate', tone: 'info', onSelect: () => openEditPlan({ ...p, id: undefined, tier_code: `${p.tier_code ?? 'PLAN'}_PLUS`, plan_name: `${p.plan_name ?? 'Plan'} (Copy)` }, false) },
            { id: 'add', label: 'Add New Plan', icon: 'create', tone: 'success', onSelect: () => openEditPlan({ tier_code: '', plan_name: '', max_users: 5, annual_fee: 15000, validity_days: 365, is_active: true, features: '' }, false) },
            { id: 'tog', label: active ? 'Deactivate Plan' : 'Activate Plan', icon: 'refresh', tone: 'info', dividerBefore: true, onSelect: () => postMut.mutate({ url: '/api/license/registry/plans', body: { id: p.id, tierCode: p.tier_code, planName: p.plan_name, maxUsers: p.max_users, annualFee: p.annual_fee, validityDays: p.validity_days, features: p.features ?? '', displayOrder: p.display_order ?? 1, isActive: !active } }) },
            { id: 'del', label: 'Delete Plan', icon: 'delete', tone: 'danger', onSelect: () => setSimpleConfirm({ title: 'Delete Subscription Plan', message: `Delete plan "${p.plan_name}" (${p.tier_code})?`, confirmLabel: 'Delete Plan', onConfirm: () => postMut.mutate({ url: `/api/license/registry/plans/${p.id}`, method: 'DELETE' }) }) },
          ]} />
        );
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const t = telQ.data;
  const r = remoteQ.data;

  return (
    <div className="erp-page-fullwidth">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ErpIcon name="security" size={22} tone="danger" />
          <div>
            <h1 className="m-0 text-lg font-extrabold">
              {view === 'CLIENTS' ? 'Master Client Registry & Licensing' : view === 'REMOTE' ? 'Remote Branch Gateway' : 'Server Telemetry'}
            </h1>
            <div className="text-xs erp-fg-neutral">1:1 Jasvi-Desktop ClientRegistry.fxml &amp; Control Plane</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <ErpButton size="sm" roleVariant={view === 'CLIENTS' ? 'primary' : 'ghost'} icon="company" onClick={() => setView('CLIENTS')}>Client Registry</ErpButton>
          <ErpButton size="sm" roleVariant={view === 'REMOTE' ? 'primary' : 'ghost'} icon="link" onClick={() => setView('REMOTE')}>Remote Gateway</ErpButton>
          <ErpButton size="sm" roleVariant={view === 'TELEMETRY' ? 'primary' : 'ghost'} icon="activity" onClick={() => setView('TELEMETRY')}>Telemetry</ErpButton>
        </div>
      </div>

      {view === 'CLIENTS' ? (
        !isSuperAdmin ? (
          <div className="erp-card p-4 erp-tone-warning text-xs font-semibold">Requires ROLE_SUPER_ADMIN authority to manage Master Client Registry.</div>
        ) : (
          <section className="erp-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                <ErpButton size="sm" roleVariant={tab === 'CLIENTS' ? 'primary' : 'ghost'} onClick={() => setTab('CLIENTS')}>Registered Clients ({clientsQ.data?.length ?? 0})</ErpButton>
                <ErpButton size="sm" roleVariant={tab === 'LEADS' ? 'primary' : 'ghost'} onClick={() => setTab('LEADS')}>Approval Requests ({pendingLeadsCount})</ErpButton>
                <ErpButton size="sm" roleVariant={tab === 'PLANS' ? 'primary' : 'ghost'} onClick={() => setTab('PLANS')}>Plans &amp; Commercial</ErpButton>
              </div>
              <div className="flex flex-wrap gap-2">
                <ErpButton size="sm" roleVariant="secondary" icon="key" onClick={() => openDeepLink({ moduleKey: 'USER_ACCESS', reference: 'MATRIX', source: 'Client Registry' })}>Permissions</ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="company" onClick={() => setWorkstationsOpen(true)}>Workstations</ErpButton>
                <ExportMenu
                  onExportExcel={() => {
                    if (tab === 'CLIENTS') {
                      triggerXlsxDownload('client-registry.xlsx', 'Clients', ['Company', 'Code', 'Machine ID', 'Tier', 'Status', 'Valid Until', 'Users', 'Annual Fee'], filteredClients.map((c) => [c.company_name, c.company_code, c.machine_id, c.tier, c.status, c.valid_until, c.max_users, Number(c.annual_fee ?? 0)]));
                      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'SUPERADMIN', fileName: 'client-registry.xlsx', status: 'COMPLETED' });
                    } else if (tab === 'LEADS') {
                      triggerXlsxDownload('licensing-leads.xlsx', 'Leads', ['Company', 'Machine ID', 'Contact', 'Phone', 'Email', 'Tier', 'UTR', 'Status'], filteredLeads.map((l) => [l.company_name, l.machine_id, l.contact_person, l.phone, l.email, l.requested_tier, l.utr_reference, l.status]));
                      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'SUPERADMIN', fileName: 'licensing-leads.xlsx', status: 'COMPLETED' });
                    } else {
                      triggerXlsxDownload('subscription-plans.xlsx', 'Plans', ['Tier Code', 'Plan Name', 'Max Users', 'Annual Fee', 'Validity Days', 'Active'], plans.map((p) => [p.tier_code, p.plan_name, p.max_users, Number(p.annual_fee ?? 0), p.validity_days, p.is_active ? 'YES' : 'NO']));
                      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'XLSX', moduleName: 'SUPERADMIN', fileName: 'subscription-plans.xlsx', status: 'COMPLETED' });
                    }
                  }}
                  onExportCsv={() => {
                    if (tab === 'CLIENTS') {
                      triggerCsvDownload('client-registry.csv', ['Company', 'Code', 'Machine ID', 'Tier', 'Status', 'Valid Until', 'Users', 'Annual Fee'], filteredClients.map((c) => [c.company_name, c.company_code, c.machine_id, c.tier, c.status, c.valid_until, c.max_users, c.annual_fee]));
                      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'SUPERADMIN', fileName: 'client-registry.csv', status: 'COMPLETED' });
                    } else if (tab === 'LEADS') {
                      triggerCsvDownload('licensing-leads.csv', ['Company', 'Machine ID', 'Contact', 'Phone', 'Email', 'Tier', 'UTR', 'Status'], filteredLeads.map((l) => [l.company_name, l.machine_id, l.contact_person, l.phone, l.email, l.requested_tier, l.utr_reference, l.status]));
                      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'SUPERADMIN', fileName: 'licensing-leads.csv', status: 'COMPLETED' });
                    } else {
                      triggerCsvDownload('subscription-plans.csv', ['Tier Code', 'Plan Name', 'Max Users', 'Annual Fee', 'Validity Days', 'Active'], plans.map((p) => [p.tier_code, p.plan_name, p.max_users, p.annual_fee, p.validity_days, p.is_active ? 'YES' : 'NO']));
                      recordDownloadTransfer({ category: 'EXPORT', fileFormat: 'CSV', moduleName: 'SUPERADMIN', fileName: 'subscription-plans.csv', status: 'COMPLETED' });
                    }
                  }}
                  onExportPdf={() => {
                    if (tab === 'CLIENTS') {
                      openPrintableRegisterPdf({ title: 'Client Registry', subtitle: `${filteredClients.length} client(s)`, headers: ['Company', 'Code', 'Machine ID', 'Tier', 'Status', 'Valid Until', 'Users', 'Annual Fee'], rows: filteredClients.map((c) => [c.company_name, c.company_code, c.machine_id, c.tier, c.status, c.valid_until, c.max_users, c.annual_fee]), moduleName: 'SUPERADMIN' });
                    } else if (tab === 'LEADS') {
                      openPrintableRegisterPdf({ title: 'Licensing Leads', subtitle: `${filteredLeads.length} lead(s)`, headers: ['Company', 'Machine ID', 'Contact', 'Phone', 'Email', 'Tier', 'UTR', 'Status'], rows: filteredLeads.map((l) => [l.company_name, l.machine_id, l.contact_person, l.phone, l.email, l.requested_tier, l.utr_reference, l.status]), moduleName: 'SUPERADMIN' });
                    } else {
                      openPrintableRegisterPdf({ title: 'Subscription Plans', subtitle: `${plans.length} plan(s)`, headers: ['Tier Code', 'Plan Name', 'Max Users', 'Annual Fee', 'Validity Days', 'Active'], rows: plans.map((p) => [p.tier_code, p.plan_name, p.max_users, p.annual_fee, p.validity_days, p.is_active ? 'YES' : 'NO']), moduleName: 'SUPERADMIN' });
                    }
                  }}
                />
                <ErpButton size="sm" roleVariant="secondary" icon="warning" onClick={() => setSimpleConfirm({ title: 'Run Expiry Watchdog', message: 'Scan all registered clients and dispatch expiry notifications now?', confirmLabel: 'Run Watchdog', onConfirm: () => postMut.mutate({ url: '/api/license/registry/watchdog/run' }) })}>Run Expiry Watchdog</ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="security" onClick={() => setSimpleConfirm({ title: 'Test Rogue Alert', message: 'Trigger a test rogue workstation alert to Super Admin channels?', confirmLabel: 'Send Test', onConfirm: () => postMut.mutate({ url: '/api/license/super/test-rogue-alert' }) })}>Test Rogue Alert</ErpButton>
                <ErpButton size="sm" roleVariant="create" icon="create" onClick={tab === 'PLANS' ? () => openEditPlan({ tier_code: '', plan_name: '', max_users: 5, annual_fee: 15000, validity_days: 365, is_active: true }, false) : openNewClient}>
                  {tab === 'PLANS' ? 'Add Plan' : '+ Register New Client'}
                </ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['license', 'registry'] })}>Refresh</ErpButton>
              </div>
            </div>

            <KpiCardRow items={[
              { id: 'tot', label: 'Total Registered Clients', value: String(statsQ.data?.totalClients ?? 0), icon: 'company', tone: 'primary', sublabel: 'Cloud & Workstation DB' },
              { id: 'act', label: 'Active Subscriptions', value: String(statsQ.data?.activeClients ?? 0), icon: 'approve', tone: 'success', sublabel: `Expiring: ${statsQ.data?.expiringClients ?? 0}` },
              { id: 'ldg', label: 'Pending Approvals', value: String(pendingLeadsCount), icon: 'clock', tone: 'warning', sublabel: pendingLeadsCount > 0 ? `${pendingLeadsCount} Pending` : 'Up to date' },
              { id: 'arr', label: 'Annual Recurring Revenue', value: formatInr(Number(statsQ.data?.arr ?? 0)), icon: 'amount', tone: 'teal', sublabel: 'Active plan fees' },
            ]} />

            {tab === 'CLIENTS' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <div className="flex-1 min-w-56"><ErpInput placeholder="Search company, code, machine ID, contact, phone..." value={clientSearch} onChange={(e) => setClientSearch(e.target.value)} /></div>
                  <ErpSelect value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                    <option value="">All Statuses</option>
                    {['ACTIVE', 'EXPIRING', 'EXPIRED', 'BLOCKED', 'RELEASED', 'REVOKED'].map((s) => <option key={s} value={s}>{s}</option>)}
                  </ErpSelect>
                  <ErpSelect value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
                    <option value="">All Modes</option>
                    <option value="ALL_MODES">ALL_MODES</option>
                    <option value="LAN_SHARED">LAN_SHARED</option>
                    <option value="LOCAL_ONLY">LOCAL_ONLY</option>
                    <option value="SHARED_CLOUD">Shared / Cloud Active</option>
                  </ErpSelect>
                  <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setClientSearch(''); setStatusFilter(''); setModeFilter(''); }}>Reset</ErpButton>
                </div>
                {clientsQ.error instanceof Error ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">{clientsQ.error.message}</div> : null}
                <ErpDataTable data={filteredClients} columns={clientCols} isLoading={clientsQ.isLoading} onRowClick={(c) => setHubClient(c)} emptyMessage="No clients found." />
              </div>
            ) : tab === 'LEADS' ? (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <div className="flex-1 min-w-56"><ErpInput placeholder="Search lead company, machine ID, UTR..." value={leadSearch} onChange={(e) => setLeadSearch(e.target.value)} /></div>
                  <ErpSelect value={leadStatus} onChange={(e) => setLeadStatus(e.target.value)}>
                    <option value="">All Statuses</option>
                    <option value="PENDING">PENDING</option>
                    <option value="APPROVED">APPROVED</option>
                    <option value="REJECTED">REJECTED</option>
                  </ErpSelect>
                  <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setLeadSearch(''); setLeadStatus(''); }}>Reset</ErpButton>
                </div>
                <ErpDataTable data={filteredLeads} columns={leadCols} isLoading={leadsQ.isLoading} onRowClick={(l) => setHubLead(l)} emptyMessage="No inbound licensing leads." />
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex justify-end">
                  <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => setCommOpen(true)}>Commercial &amp; Platform Security Settings</ErpButton>
                </div>
                <ErpDataTable data={plans.map((p, i) => ({ ...p, id: p.id ?? i }))} columns={planCols} isLoading={plansQ.isLoading} onRowClick={(p) => setHubPlan(p)} emptyMessage="No subscription plans found." />
              </div>
            )}
          </section>
        )
      ) : view === 'REMOTE' ? (
        !isSuperAdmin && !isAdmin ? (
          <div className="erp-card p-4 erp-tone-warning text-xs font-semibold">Requires Admin or Super Admin authority.</div>
        ) : (
          <section className="erp-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusBadge status={r?.active ? 'ONLINE' : (r?.status ?? 'OFFLINE')} tone={r?.active ? 'success' : 'warning'} />
                <span className="text-xs erp-fg-neutral">Port: <strong className="erp-mono">{r?.port ?? '—'}</strong> • Uptime: <strong className="erp-mono">{formatWorkDuration(Number(r?.uptimeSeconds ?? 0))}</strong></span>
              </div>
              <div className="flex gap-2">
                <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void remoteQ.refetch()}>Refresh</ErpButton>
                <ErpButton size="sm" roleVariant="save" icon="link" onClick={() => postMut.mutate({ url: '/api/remote-access/start' })}>Start Tunnel</ErpButton>
                <ErpButton size="sm" roleVariant="delete" icon="cancel" onClick={() => postMut.mutate({ url: '/api/remote-access/stop' })}>Stop Tunnel</ErpButton>
              </div>
            </div>
            {r?.error ? <div className="erp-card p-3 erp-tone-warning text-xs font-semibold">{r.error}</div> : null}
            <div className="erp-card p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="erp-fg-neutral font-semibold">Live Tunnel URL: </span>
                <span className="erp-mono font-bold erp-fg-primary">{r?.liveUrl || r?.url || 'No active ad-hoc tunnel (disabled automatically on cloud UAT/PROD deployments)'}</span>
              </div>
              {(r?.liveUrl || r?.url) ? (
                <div className="flex gap-1.5">
                  <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => { void navigator.clipboard?.writeText(r?.liveUrl || r?.url || ''); pushToast({ tone: 'success', title: 'URL copied' }); }}>Copy</ErpButton>
                  <ErpButton size="sm" roleVariant="primary" icon="link" onClick={() => openExternal(r?.liveUrl || r?.url || '')}>Open</ErpButton>
                </div>
              ) : null}
            </div>
            {(r?.liveUrl || r?.url) ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
                <div className="erp-card p-4 flex flex-col items-center gap-2">
                  <div className="text-xs font-bold">Scan QR to Connect Mobile / Remote Branch</div>
                  {qrBlobUrl ? (
                    <img src={qrBlobUrl} alt="Remote Tunnel QR Code" className="w-52 h-52" />
                  ) : (
                    <div className="text-xs erp-fg-neutral">Loading QR image...</div>
                  )}
                </div>
                <div className="erp-card p-4 text-xs space-y-2">
                  <div className="font-bold">Connection Instructions</div>
                  <div>1. Open the Jasvi Mobile App or any remote browser.</div>
                  <div>2. Scan the QR code or paste the Live Tunnel URL above.</div>
                  <div>3. Sign in with an active ERP user account (MFA enforced if enabled).</div>
                  <div className="erp-fg-neutral">Tunnel uptime: <strong className="erp-mono">{formatWorkDuration(Number(r?.uptimeSeconds ?? 0))}</strong> • Port: <strong className="erp-mono">{r?.port ?? '—'}</strong></div>
                </div>
              </div>
            ) : null}
          </section>
        )
      ) : (
        <section className="erp-card p-5 space-y-4">
          <div className="flex justify-end">
            <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void telQ.refetch()}>Refresh Telemetry</ErpButton>
          </div>
          <KpiCardRow items={[
            { id: 'env', label: 'Environment', value: t?.environment || 'LIVE', icon: 'company', tone: 'primary', sublabel: t?.serverIp || '—' },
            { id: 'ram', label: 'RAM Usage', value: `${Number(t?.ramUsagePercent ?? 0).toFixed(1)}%`, icon: 'activity', tone: Number(t?.ramUsagePercent ?? 0) > 85 ? 'danger' : 'success', sublabel: `${fmtBytes(t?.availableRamBytes)} free / ${fmtBytes(t?.totalRamBytes)}` },
            { id: 'dsk', label: 'Disk Usage', value: `${Number(t?.diskUsagePercent ?? 0).toFixed(1)}%`, icon: 'database', tone: Number(t?.diskUsagePercent ?? 0) > 85 ? 'danger' : 'teal', sublabel: `${fmtBytes(t?.freeDiskBytes)} free / ${fmtBytes(t?.totalDiskBytes)}` },
            { id: 'jvm', label: 'JVM Heap', value: fmtBytes(t?.jvmHeapUsedBytes), icon: 'layers', tone: 'purple', sublabel: `Max ${fmtBytes(t?.jvmHeapMaxBytes)}` },
          ]} />
          <div className="erp-card p-3 text-xs space-y-1">
            <div><span className="erp-fg-neutral font-semibold">Status: </span><StatusBadge status={t?.status ?? 'UP'} tone="success" /></div>
            <div><span className="erp-fg-neutral font-semibold">Swap: </span><span className="erp-mono">{fmtBytes(t?.swapFreeBytes)} free / {fmtBytes(t?.swapTotalBytes)}</span></div>
            <div><span className="erp-fg-neutral font-semibold">Process Summary: </span><span className="erp-mono">{t?.processMemorySummary || '—'}</span></div>
            <div><span className="erp-fg-neutral font-semibold">Timestamp: </span><span className="erp-mono">{t?.timestamp ? formatBusinessDateTime(t.timestamp) : '—'}</span></div>
          </div>
        </section>
      )}

      {/* 1:1 Single-Click Action Hubs */}
      <ClientActionHubModal
        client={hubClient}
        comm={commQ.data}
        onClose={() => setHubClient(null)}
        onLiveUsers={(c) => { setHubClient(null); setUsersTarget(c); }}
        onWorkstations={(c) => { setHubClient(null); setWsTarget(c); }}
        onPermissionMatrix={(c) => { setHubClient(null); openDeepLink({ moduleKey: 'USER_ACCESS', reference: c.company_code ?? '', source: 'Client Registry' }); }}
        onProvisionAdmin={(c) => { setHubClient(null); setAdminTarget(c); setAdminForm({ fullName: c.contact_person ?? '', email: c.email ?? '', phone: c.phone ?? '', username: '' }); }}
        onReleaseSeat={(c) => { setHubClient(null); setSimpleConfirm({ title: 'Release Workstation Seat', message: `Release primary hardware seat ${formatMachineId(c.machine_id)}?`, confirmLabel: 'Release Seat', onConfirm: () => { if (c.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(c.machine_id)}/release` }); } }); }}
        onUpdateUrl={(c) => { setHubClient(null); setUrlTarget(c); setUrlVal(c.remote_url ?? ''); setUrlPinned(Boolean(c.url_pinned)); setNotifyAdmin(true); }}
        onEditPlan={(c) => openEditClient(c)}
        onLinkTemplates={(c) => { setHubClient(null); setTemplateClient(c); }}
        onRenewOneYear={(c) => { setHubClient(null); postMut.mutate({ url: `/api/license/registry/renew/${c.id}`, body: { days: 365, utrReference: '', amountPaid: Number(c.annual_fee ?? 0) } }); }}
        onCustomRenew={(c) => { setHubClient(null); setRenewTarget(c); setRenewDays('365'); setRenewUtr(''); setRenewAmount(String(c.annual_fee ?? 0)); }}
        onWhatsApp={handleDispatchWhatsApp}
        onEmail={(c) => postMut.mutate({ url: `/api/license/registry/clients/${c.id}/dispatch-email` })}
        onDispatchAll={(c) => postMut.mutate({ url: `/api/license/registry/clients/${c.id}/dispatch` })}
        onKickSessions={(c) => { setHubClient(null); setSimpleConfirm({ title: 'Kick Active Sessions', message: `Force sign-out all sessions for ${c.company_name}?`, confirmLabel: 'Kick All', onConfirm: () => { if (c.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(c.machine_id)}/users/ALL/kick` }); } }); }}
        onRevoke={(c) => { setHubClient(null); setConfirmOp({ kind: 'REVOKE', client: c }); setConfirmText(''); }}
        onDelete={handleDeleteClient}
      />

      <LeadActionHubModal
        lead={hubLead}
        onClose={() => setHubLead(null)}
        onApprove={(l) => { setHubLead(null); setApproveLead(l); setApproveTier(l.requested_tier || 'ENTERPRISE'); setApproveDays(String(l.requested_days || 365)); }}
        onReject={(l) => { setHubLead(null); setRejectLead(l); setRejectReason(''); }}
        onWhatsApp={(l) => openExternal(buildWaUrl(l.phone, `Hello ${l.contact_person || l.company_name}, regarding your Jasvi ERP license request.`))}
        onEmail={(l) => { if (l.email) openExternal(`mailto:${encodeURIComponent(l.email)}?subject=${encodeURIComponent(`Jasvi ERP License Request — ${l.company_name ?? ''}`)}`); }}
        onDelete={(l) => { setHubLead(null); setSimpleConfirm({ title: 'Delete Lead', message: `Delete lead "${l.company_name}"?`, confirmLabel: 'Delete', onConfirm: () => postMut.mutate({ url: `/api/license/registry/leads/${l.id}`, method: 'DELETE' }) }); }}
      />

      <PlanActionHubModal
        plan={hubPlan}
        onClose={() => setHubPlan(null)}
        onEdit={(p) => openEditPlan(p, false)}
        onViewDetails={(p) => openEditPlan(p, true)}
        onClone={(p) => openEditPlan({ ...p, id: undefined, tier_code: `${p.tier_code ?? 'PLAN'}_PLUS`, plan_name: `${p.plan_name ?? 'Plan'} (Copy)` }, false)}
        onToggleActive={(p) => { setHubPlan(null); postMut.mutate({ url: '/api/license/registry/plans', body: { id: p.id, tierCode: p.tier_code, planName: p.plan_name, maxUsers: p.max_users, annualFee: p.annual_fee, validityDays: p.validity_days, features: p.features ?? '', displayOrder: p.display_order ?? 1, isActive: p.is_active === false } }); }}
        onDelete={(p) => { setHubPlan(null); setSimpleConfirm({ title: 'Delete Plan', message: `Delete plan "${p.plan_name}"?`, confirmLabel: 'Delete', onConfirm: () => postMut.mutate({ url: `/api/license/registry/plans/${p.id}`, method: 'DELETE' }) }); }}
      />

      <LinkTemplatesModal client={templateClient} onClose={() => setTemplateClient(null)} />

      {/* Styled Confirm Modal (replaces window.confirm) */}
      <ModalFrame open={Boolean(simpleConfirm)} title={simpleConfirm?.title ?? 'Confirm'} icon="warning" size="sm" onClose={() => setSimpleConfirm(null)}>
        {simpleConfirm ? (
          <div className="space-y-3 text-xs">
            <p className="m-0">{simpleConfirm.message}</p>
            <div className="flex justify-end gap-2">
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setSimpleConfirm(null)}>Cancel</ErpButton>
              <ErpButton size="sm" roleVariant="delete" onClick={() => { const fn = simpleConfirm.onConfirm; setSimpleConfirm(null); fn(); }}>{simpleConfirm.confirmLabel || 'Confirm'}</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Register / Edit Client Modal w/ Dynamic Plans & 51-Module Toggle Panel */}
      <ModalFrame open={Boolean(clientForm)} size="xl" title={clientForm?.id ? 'Edit Client Plan & Module Access' : 'Register New Client'} icon="company" onClose={() => setClientForm(null)}>
        {clientForm ? (
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveClientMut.mutate(); }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <FormField label="Company Name" required htmlFor="sc-cn"><ErpInput id="sc-cn" value={String(clientForm.companyName ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, companyName: e.target.value }))} /></FormField>
              <FormField label="Company Code" htmlFor="sc-cc"><ErpInput id="sc-cc" value={String(clientForm.companyCode ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, companyCode: e.target.value.toUpperCase() }))} /></FormField>
              <FormField label="Machine ID" required htmlFor="sc-mid"><ErpInput id="sc-mid" readOnly={Boolean(clientForm.id)} value={String(clientForm.machineId ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, machineId: e.target.value }))} /></FormField>
              <FormField label="Tier (Dynamic Plans)" htmlFor="sc-tr">
                <ErpSelect
                  id="sc-tr"
                  value={String(clientForm.tier ?? 'ENTERPRISE')}
                  onChange={(e) => {
                    const code = e.target.value;
                    const found = plans.find((pl) => pl.tier_code === code);
                    setClientForm((p) => ({
                      ...p,
                      tier: code,
                      ...(found ? { maxUsers: Number(found.max_users ?? 5), annualFee: Number(found.annual_fee ?? 0) } : {}),
                    }));
                    if (found?.features) setClientFeatures(Array.from(parseFeatureSet(found.features)));
                  }}
                >
                  {plans.map((pl) => <option key={pl.tier_code} value={pl.tier_code}>{pl.plan_name} ({pl.tier_code})</option>)}
                  {!plans.some((pl) => pl.tier_code === String(clientForm.tier)) ? <option value={String(clientForm.tier ?? 'ENTERPRISE')}>{String(clientForm.tier ?? 'ENTERPRISE')}</option> : null}
                </ErpSelect>
              </FormField>
              <FormField label="Deployment Mode" htmlFor="sc-dm">
                <ErpSelect id="sc-dm" value={String(clientForm.allowedDeploymentModes ?? 'ALL_MODES')} onChange={(e) => setClientForm((p) => ({ ...p, allowedDeploymentModes: e.target.value }))}>
                  <option value="ALL_MODES">ALL_MODES</option>
                  <option value="LAN_SHARED">LAN_SHARED</option>
                  <option value="LOCAL_ONLY">LOCAL_ONLY</option>
                </ErpSelect>
              </FormField>
              <FormField label="Contact Person" required htmlFor="sc-cp"><ErpInput id="sc-cp" value={String(clientForm.contactPerson ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, contactPerson: e.target.value }))} /></FormField>
              <FormField label="Phone" required htmlFor="sc-ph"><ErpInput id="sc-ph" value={String(clientForm.phone ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, phone: e.target.value }))} /></FormField>
              <FormField label="Email" required htmlFor="sc-em"><ErpInput id="sc-em" type="email" value={String(clientForm.email ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, email: e.target.value }))} /></FormField>
              <FormField label="Max Users" htmlFor="sc-mu"><ErpInput id="sc-mu" type="number" value={String(clientForm.maxUsers ?? 5)} onChange={(e) => setClientForm((p) => ({ ...p, maxUsers: Number(e.target.value) || 5 }))} /></FormField>
              <FormField label="Annual Fee (₹)" htmlFor="sc-af"><ErpInput id="sc-af" type="number" value={String(clientForm.annualFee ?? 0)} onChange={(e) => setClientForm((p) => ({ ...p, annualFee: Number(e.target.value) || 0 }))} /></FormField>
              <FormField label="Validity Days" htmlFor="sc-dy"><ErpInput id="sc-dy" type="number" value={String(clientForm.days ?? 365)} onChange={(e) => setClientForm((p) => ({ ...p, days: Number(e.target.value) || 365, preserveValidity: false }))} /></FormField>
              <FormField label="Shared Base URL" htmlFor="sc-ru"><ErpInput id="sc-ru" value={String(clientForm.remoteUrl ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, remoteUrl: e.target.value }))} /></FormField>
            </div>
            <div className="flex flex-wrap gap-2">
              {commQ.data?.oracleProdUrl ? <ErpButton type="button" size="sm" roleVariant="secondary" onClick={() => setClientForm((p) => ({ ...p, remoteUrl: commQ.data?.oracleProdUrl ?? '' }))}>Preset: Oracle PROD</ErpButton> : null}
              {commQ.data?.oracleUatUrl ? <ErpButton type="button" size="sm" roleVariant="secondary" onClick={() => setClientForm((p) => ({ ...p, remoteUrl: commQ.data?.oracleUatUrl ?? '' }))}>Preset: Oracle UAT</ErpButton> : null}
              <ErpButton type="button" size="sm" roleVariant="ghost" onClick={() => setClientForm((p) => ({ ...p, remoteUrl: '' }))}>Clear (Local)</ErpButton>
            </div>
            <div className="flex flex-wrap gap-6">
              <ErpToggleSwitch checked={Boolean(clientForm.isPurchased)} onChange={(v) => setClientForm((p) => ({ ...p, isPurchased: v }))} label="Purchased License" tone="success" />
              <ErpToggleSwitch checked={Boolean(clientForm.urlPinned)} onChange={(v) => setClientForm((p) => ({ ...p, urlPinned: v }))} label="Lock / Pin Endpoint URL" tone="warning" />
              {!clientForm.id ? <ErpToggleSwitch checked={Boolean(clientForm.autoCreateAdmin)} onChange={(v) => setClientForm((p) => ({ ...p, autoCreateAdmin: v }))} label="Auto-Create Company Admin" tone="primary" /> : null}
            </div>
            <ModuleTogglePanel selected={new Set(clientFeatures)} onChange={setClientFeatures} />
            <FormField label="Notes" htmlFor="sc-nt"><ErpTextarea id="sc-nt" value={String(clientForm.notes ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setClientForm(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" disabled={saveClientMut.isPending}>Save &amp; Sign License</ErpButton>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      {/* Renew Modal */}
      <ModalFrame open={Boolean(renewTarget)} title={`Custom Renewal — ${renewTarget?.company_name ?? ''}`} icon="calendar" size="sm" onClose={() => setRenewTarget(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (renewTarget) { postMut.mutate({ url: `/api/license/registry/renew/${renewTarget.id}`, body: { days: Number(renewDays) || 365, utrReference: renewUtr, amountPaid: Number(renewAmount) || 0 } }); setRenewTarget(null); } }}>
          <FormField label="Renewal Days" htmlFor="rn-d"><ErpInput id="rn-d" type="number" value={renewDays} onChange={(e) => setRenewDays(e.target.value)} /></FormField>
          <FormField label="UTR Reference" htmlFor="rn-u"><ErpInput id="rn-u" value={renewUtr} onChange={(e) => setRenewUtr(e.target.value)} /></FormField>
          <FormField label="Amount Paid (₹)" htmlFor="rn-a"><ErpInput id="rn-a" type="number" value={renewAmount} onChange={(e) => setRenewAmount(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setRenewTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Renew</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Shared URL Modal w/ Presets & notifyAdmin */}
      <ModalFrame open={Boolean(urlTarget)} title={`Shared Base URL — ${urlTarget?.company_name ?? ''}`} icon="link" size="sm" onClose={() => setUrlTarget(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (urlTarget) { postMut.mutate({ url: `/api/license/registry/clients/${urlTarget.id}/shared-url`, body: { remoteUrl: urlVal, urlPinned, notifyAdmin } }); setUrlTarget(null); } }}>
          <FormField label="Remote / Shared Base URL" htmlFor="su-url"><ErpInput id="su-url" value={urlVal} onChange={(e) => setUrlVal(e.target.value)} /></FormField>
          <div className="flex flex-wrap gap-1.5">
            {commQ.data?.oracleProdUrl ? <ErpButton type="button" size="sm" roleVariant="secondary" onClick={() => setUrlVal(commQ.data?.oracleProdUrl ?? '')}>Oracle PROD</ErpButton> : null}
            {commQ.data?.oracleUatUrl ? <ErpButton type="button" size="sm" roleVariant="secondary" onClick={() => setUrlVal(commQ.data?.oracleUatUrl ?? '')}>Oracle UAT</ErpButton> : null}
            <ErpButton type="button" size="sm" roleVariant="ghost" onClick={() => setUrlVal('')}>Clear (Local)</ErpButton>
          </div>
          <ErpToggleSwitch checked={urlPinned} onChange={setUrlPinned} label="Pin / Lock Endpoint URL" tone="warning" />
          <ErpToggleSwitch checked={notifyAdmin} onChange={setNotifyAdmin} label="Notify Company Admin via WhatsApp" tone="success" />
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setUrlTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save URL</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Revoke / Delete Double-Confirm Modal */}
      <ModalFrame open={Boolean(confirmOp)} title={`${confirmOp?.kind === 'REVOKE' ? 'Revoke' : 'Delete'} Client — ${confirmOp?.client.company_name ?? ''}`} icon="warning" size="sm" onClose={() => setConfirmOp(null)}>
        <div className="space-y-3 text-xs">
          <p className="m-0">Type <strong>{confirmOp?.kind}</strong> to confirm this destructive operation.</p>
          <ErpInput value={confirmText} onChange={(e) => setConfirmText(e.target.value)} placeholder={confirmOp?.kind ?? ''} />
          <div className="flex justify-end gap-2">
            <ErpButton roleVariant="ghost" onClick={() => setConfirmOp(null)}>Cancel</ErpButton>
            <ErpButton roleVariant="delete" disabled={confirmText.trim().toUpperCase() !== confirmOp?.kind} onClick={() => {
              if (!confirmOp) return;
              if (confirmOp.kind === 'REVOKE') postMut.mutate({ url: `/api/license/registry/revoke/${confirmOp.client.id}` });
              else postMut.mutate({ url: `/api/license/registry/clients/${confirmOp.client.id}`, method: 'DELETE' });
              setConfirmOp(null);
            }}>Confirm</ErpButton>
          </div>
        </div>
      </ModalFrame>

      {/* Provision Admin Modal + Credentials Copy Dialog */}
      <ModalFrame open={Boolean(adminTarget)} title={`Create / View Company Admin — ${adminTarget?.company_name ?? ''}`} icon="userCheck" size="sm" onClose={() => setAdminTarget(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (adminTarget) { postMut.mutate({ url: `/api/license/registry/clients/${adminTarget.id}/provision-admin`, body: { ...adminForm, forceNew: true } }); setAdminTarget(null); } }}>
          <FormField label="Full Name" htmlFor="pa-fn"><ErpInput id="pa-fn" value={adminForm.fullName} onChange={(e) => setAdminForm((p) => ({ ...p, fullName: e.target.value }))} /></FormField>
          <FormField label="Email" htmlFor="pa-em"><ErpInput id="pa-em" type="email" value={adminForm.email} onChange={(e) => setAdminForm((p) => ({ ...p, email: e.target.value }))} /></FormField>
          <FormField label="Phone" htmlFor="pa-ph"><ErpInput id="pa-ph" value={adminForm.phone} onChange={(e) => setAdminForm((p) => ({ ...p, phone: e.target.value }))} /></FormField>
          <FormField label="Username (optional)" htmlFor="pa-un"><ErpInput id="pa-un" value={adminForm.username} onChange={(e) => setAdminForm((p) => ({ ...p, username: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setAdminTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Provision Admin</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(adminCreds)} title="Provisioned Admin Credentials" icon="key" size="sm" onClose={() => setAdminCreds(null)}>
        {adminCreds ? (
          <div className="space-y-3 text-xs">
            <div className="erp-card p-3 space-y-1">
              <div>Username: <strong className="erp-mono erp-fg-primary">{adminCreds.username}</strong></div>
              <div>Temp Password: <strong className="erp-mono erp-fg-success">{adminCreds.tempPassword}</strong></div>
            </div>
            <div className="flex justify-end gap-2">
              <ErpButton size="sm" roleVariant="primary" icon="duplicate" onClick={() => { void navigator.clipboard?.writeText(`Username: ${adminCreds.username}\nPassword: ${adminCreds.tempPassword}`); pushToast({ tone: 'success', title: 'Credentials Copied' }); }}>Copy Credentials</ErpButton>
              <ErpButton size="sm" roleVariant="ghost" onClick={() => setAdminCreds(null)}>Close</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Workstations Modal (Full Columns) */}
      <ModalFrame open={Boolean(wsTarget)} size="xl" title={`All Machines & Mode — ${wsTarget?.company_name ?? ''}`} subtitle={`Active ${wsQ.data?.activeCount ?? 0} / ${wsQ.data?.maxUsers ?? wsTarget?.max_users ?? 0} • ${wsTarget?.tier ?? ''}`} icon="layers" onClose={() => setWsTarget(null)}>
        <div className="space-y-2">
          <div className="flex justify-end"><ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void wsQ.refetch()}>Refresh</ErpButton></div>
          <ErpDataTable
            data={(wsQ.data?.workstations ?? []).map((w, i) => ({ ...w, id: w.id ?? i }))}
            isLoading={wsQ.isLoading}
            columns={[
              {
                accessorKey: 'machine_id',
                header: 'Machine ID',
                cell: ({ row }) => (
                  <ErpButton size="sm" roleVariant="ghost" icon="duplicate" onClick={() => { void navigator.clipboard?.writeText(row.original.machine_id); pushToast({ tone: 'success', title: 'Machine ID copied' }); }}>
                    <span className="erp-mono erp-fg-primary">{formatMachineId(row.original.machine_id)}</span>
                    {row.original.is_primary_host ? <span className="ml-1"><StatusBadge status="Primary" tone="indigo" /></span> : null}
                  </ErpButton>
                ),
              },
              { accessorKey: 'client_platform', header: 'OS / Platform' },
              { accessorKey: 'client_version', header: 'App Build' },
              { id: 'mode', header: 'Mode / Storage', cell: ({ row }) => `${row.original.deployment_mode ?? '—'} ${row.original.workspace_type ? `• ${row.original.workspace_type}` : ''}` },
              { id: 'lastUser', header: 'Last Signed-In User', cell: ({ row }) => `${row.original.last_username ?? '—'} ${row.original.last_role ? `(${row.original.last_role})` : ''}` },
              { accessorKey: 'last_ip', header: 'Last IP' },
              { accessorKey: 'last_seen_at', header: 'Last Seen', cell: ({ row }) => row.original.last_seen_at ? formatBusinessDateTime(row.original.last_seen_at) : '—' },
              { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} />, meta: { align: 'center' } },
              {
                id: 'rel',
                header: 'Action',
                cell: ({ row }) => (
                  <ErpButton size="sm" roleVariant="delete" onClick={() => setSimpleConfirm({ title: 'Release Workstation', message: `Release seat ${formatMachineId(row.original.machine_id)}?`, confirmLabel: 'Release', onConfirm: () => postMut.mutate({ url: `/api/license/company/workstations/${encodeURIComponent(row.original.machine_id)}/release?companyCode=${encodeURIComponent(wsTarget?.company_code ?? '')}` }) })}>
                    Release
                  </ErpButton>
                ),
                meta: { align: 'center' },
              },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Live Users & Work Hours Modal (Full Range, DAILY/SUMMARY, History & Archive) */}
      <ModalFrame open={Boolean(usersTarget)} size="xl" title={`Live Users & Work Hours — ${usersTarget?.company_name ?? ''}`} subtitle={`Machine: ${formatMachineId(usersTarget?.machine_id)} • Plan: ${usersTarget?.tier ?? ''}`} icon="customer" onClose={() => { setUsersTarget(null); setSessionUser(null); setMonthlyArchiveOpen(false); }}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <ErpButton size="sm" roleVariant={userViewMode === 'SUMMARY' ? 'primary' : 'ghost'} onClick={() => setUserViewMode('SUMMARY')}>User Summary</ErpButton>
              <ErpButton size="sm" roleVariant={userViewMode === 'DAILY' ? 'primary' : 'ghost'} onClick={() => setUserViewMode('DAILY')}>Day-Wise</ErpButton>
              <ErpDatePicker value={userFrom} onChange={setUserFrom} />
              <ErpDatePicker value={userTo} onChange={setUserTo} />
            </div>
            <div className="flex flex-wrap gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="layers" onClick={() => { if (usersTarget) setWsTarget(usersTarget); }}>Registered Machines</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="calendar" onClick={() => setMonthlyArchiveOpen(true)}>Monthly Archive</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void usersQ.refetch()}>Refresh</ErpButton>
            </div>
          </div>
          <ErpDataTable
            data={(usersQ.data ?? []).map((u, i) => ({ ...u, id: u.id ?? i }))}
            isLoading={usersQ.isLoading}
            onRowClick={(u) => setSessionUser(u.username)}
            columns={[
              ...(userViewMode === 'DAILY' ? [{ accessorKey: 'work_date', header: 'Work Date', cell: ({ row }: { row: { original: ClientUserActivityRow } }) => formatBusinessDate(row.original.work_date) }] : []),
              { accessorKey: 'username', header: 'Username', cell: ({ row }) => <span className="font-bold erp-fg-primary">{row.original.username}</span> },
              { accessorKey: 'role_code', header: 'Role' },
              {
                accessorKey: 'client_platform',
                header: 'Channel',
                cell: ({ row }) => {
                  const ch = (row.original.client_platform ?? 'DESKTOP').toUpperCase();
                  return <StatusBadge status={ch === 'WEB' ? 'WEB ADMIN' : ch} tone={ch === 'WEB' ? 'info' : ch === 'MOBILE' ? 'teal' : 'neutral'} />;
                },
                meta: { align: 'center' },
              },
              { accessorKey: 'machine_id', header: 'Terminal ID', cell: ({ row }) => <span className="erp-mono">{formatMachineId(row.original.machine_id)}</span> },
              { accessorKey: 'first_login_today', header: 'First Login', cell: ({ row }) => row.original.first_login_today ? formatBusinessDateTime(row.original.first_login_today) : '—' },
              { accessorKey: 'last_logout_today', header: 'Last Active / Logout', cell: ({ row }) => row.original.last_logout_today ? formatBusinessDateTime(row.original.last_logout_today) : (row.original.last_heartbeat ? formatBusinessDateTime(row.original.last_heartbeat) : '—') },
              { accessorKey: 'session_count', header: 'Sessions', meta: { align: 'right' } },
              { id: 'dur', header: 'Total Work', cell: ({ row }) => <ErpButton size="sm" roleVariant="ghost" onClick={() => setSessionUser(row.original.username)}><span className="erp-mono erp-fg-teal font-bold">{formatWorkDuration(row.original.total_seconds_today)}</span></ErpButton>, meta: { align: 'right' } },
              { accessorKey: 'is_active_now', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.is_active_now ? 'ONLINE' : 'OFFLINE'} tone={row.original.is_active_now ? 'success' : 'neutral'} />, meta: { align: 'center' } },
              {
                id: 'act',
                header: 'Actions',
                cell: ({ row }) => {
                  const u = row.original;
                  const locked = Boolean(u.is_locked);
                  const active = u.is_user_active === undefined ? true : Boolean(u.is_user_active);
                  return (
                    <ActionMenu items={[
                      { id: 'hist', label: 'View Session Breakdown', icon: 'clock', tone: 'info', onSelect: () => setSessionUser(u.username) },
                      { id: 'kick', label: 'Kick Session', icon: 'cancel', tone: 'danger', onSelect: () => setSimpleConfirm({ title: 'Kick Session', message: `Kick active session for "${u.username}"?`, confirmLabel: 'Kick', onConfirm: () => { if (usersTarget?.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(usersTarget.machine_id)}/users/${encodeURIComponent(u.username)}/kick` }); } }) },
                      { id: 'lock', label: locked ? 'Unlock Account' : 'Lock Account', icon: 'lock', tone: locked ? 'success' : 'warning', onSelect: () => { if (usersTarget?.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(usersTarget.machine_id)}/users/${encodeURIComponent(u.username)}/${locked ? 'unlock' : 'lock'}` }); } },
                      { id: 'actv', label: active ? 'Deactivate User' : 'Activate User', icon: 'userCheck', tone: active ? 'warning' : 'success', onSelect: () => { if (usersTarget?.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(usersTarget.machine_id)}/users/${encodeURIComponent(u.username)}/active?active=${!active}` }); } },
                    ]} />
                  );
                },
                meta: { align: 'center' },
              },
            ]}
          />
        </div>
      </ModalFrame>

      {/* Session Breakdown Sub-Modal */}
      <ModalFrame open={Boolean(sessionUser)} size="lg" title={`Session Breakdown — ${sessionUser ?? ''}`} icon="clock" onClose={() => setSessionUser(null)}>
        <ErpDataTable
          data={(userHistoryQ.data ?? []).map((s, i) => ({ ...s, id: `${s.work_date ?? 'd'}-${s.session_number ?? i}-${i}` }))}
          isLoading={userHistoryQ.isLoading}
          columns={[
            { accessorKey: 'work_date', header: 'Work Date', cell: ({ row }) => row.original.work_date ? formatBusinessDate(row.original.work_date) : '—' },
            { accessorKey: 'session_number', header: 'Session #', cell: ({ row }) => `#${row.original.session_number ?? 1}`, meta: { align: 'center' } },
            { id: 'start', header: 'Session Start', cell: ({ row }) => { const ts = row.original.session_start || row.original.first_login_today; return ts ? formatBusinessDateTime(ts) : '—'; } },
            { id: 'end', header: 'Session End', cell: ({ row }) => { const ts = row.original.session_end || row.original.effective_end_time || row.original.last_logout_today || row.original.last_heartbeat; return row.original.is_active_now ? 'Active' : (ts ? formatBusinessDateTime(ts) : '—'); } },
            { id: 'dur', header: 'Duration', cell: ({ row }) => formatWorkDuration(row.original.duration_seconds ?? row.original.total_seconds_today), meta: { align: 'right' } },
            { accessorKey: 'day_total_seconds', header: 'Day Total', cell: ({ row }) => formatWorkDuration(row.original.day_total_seconds ?? row.original.total_seconds_today), meta: { align: 'right' } },
            { accessorKey: 'is_active_now', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.is_active_now ? 'ACTIVE' : 'CLOSED'} tone={row.original.is_active_now ? 'success' : 'neutral'} />, meta: { align: 'center' } },
          ]}
        />
      </ModalFrame>

      {/* Monthly Archive Sub-Modal */}
      <ModalFrame open={monthlyArchiveOpen} size="lg" title={`Monthly Telemetry Archive — ${usersTarget?.company_name ?? ''}`} icon="calendar" onClose={() => setMonthlyArchiveOpen(false)}>
        <ErpDataTable
          data={(monthlyQ.data ?? []).map((mt, i) => ({ ...mt, id: mt.year_month ?? i }))}
          isLoading={monthlyQ.isLoading}
          columns={[
            { accessorKey: 'year_month', header: 'Month' },
            { accessorKey: 'distinct_users', header: 'Distinct Users', meta: { align: 'right' } },
            { accessorKey: 'active_days', header: 'Active Days', meta: { align: 'right' } },
            { accessorKey: 'session_count', header: 'Sessions', meta: { align: 'right' } },
            { accessorKey: 'peak_concurrent_users', header: 'Peak Users', meta: { align: 'right' } },
            { accessorKey: 'total_work_seconds', header: 'Total Work', cell: ({ row }) => formatWorkDuration(row.original.total_work_seconds), meta: { align: 'right' } },
            { accessorKey: 'archived_at', header: 'Archived', cell: ({ row }) => row.original.archived_at ? formatBusinessDateTime(row.original.archived_at) : '—' },
          ]}
        />
      </ModalFrame>

      {/* Approve / Reject Lead Modals */}
      <ModalFrame open={Boolean(approveLead)} title={`Approve Lead — ${approveLead?.company_name ?? ''}`} subtitle={approveLead ? `UTR: ${approveLead.utr_reference || '—'} • ${formatInr(Number(approveLead.payment_amount ?? 0))}` : undefined} icon="approve" size="sm" onClose={() => setApproveLead(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (approveLead) { postMut.mutate({ url: `/api/license/registry/leads/${approveLead.id}/approve`, body: { tier: approveTier, days: Number(approveDays) || 365 } }); setApproveLead(null); } }}>
          <FormField label="Tier" htmlFor="al-t">
            <ErpSelect id="al-t" value={approveTier} onChange={(e) => setApproveTier(e.target.value)}>
              {plans.map((pl) => <option key={pl.tier_code} value={pl.tier_code}>{pl.plan_name} ({pl.tier_code})</option>)}
              {!plans.some((pl) => pl.tier_code === approveTier) ? <option value={approveTier}>{approveTier}</option> : null}
            </ErpSelect>
          </FormField>
          <FormField label="Validity Days" htmlFor="al-d"><ErpInput id="al-d" type="number" value={approveDays} onChange={(e) => setApproveDays(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setApproveLead(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Approve &amp; Issue</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(rejectLead)} title={`Reject Lead #${rejectLead?.id ?? ''} — ${rejectLead?.company_name ?? ''}`} subtitle={rejectLead?.utr_reference ? `UTR: ${rejectLead.utr_reference}` : undefined} icon="reject" size="sm" onClose={() => setRejectLead(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (rejectLead) { postMut.mutate({ url: `/api/license/registry/leads/${rejectLead.id}/reject`, body: { reason: rejectReason } }); setRejectLead(null); } }}>
          <FormField label="Reason" required htmlFor="rl-r"><ErpTextarea id="rl-r" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setRejectLead(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="delete">Confirm Reject</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Plan Create/Edit/View Modal w/ ModuleTogglePanel & Active Toggle */}
      <ModalFrame open={Boolean(planForm)} size="xl" title={planReadOnly ? `Plan & Modules — ${planForm?.plan_name ?? ''}` : planForm?.id ? 'Edit Subscription Plan & Modules' : 'New Subscription Plan'} icon="tag" onClose={() => setPlanForm(null)}>
        {planForm ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!planReadOnly) savePlanMut.mutate(); }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <FormField label="Tier Code" required htmlFor="pl-tc"><ErpInput id="pl-tc" readOnly={planReadOnly} value={planForm.tier_code ?? ''} onChange={(e) => setPlanForm((p) => ({ ...p, tier_code: e.target.value.toUpperCase() }))} /></FormField>
              <FormField label="Plan Name" required htmlFor="pl-pn"><ErpInput id="pl-pn" readOnly={planReadOnly} value={planForm.plan_name ?? ''} onChange={(e) => setPlanForm((p) => ({ ...p, plan_name: e.target.value }))} /></FormField>
              <FormField label="Annual Fee (₹)" htmlFor="pl-af"><ErpInput id="pl-af" type="number" readOnly={planReadOnly} value={String(planForm.annual_fee ?? 0)} onChange={(e) => setPlanForm((p) => ({ ...p, annual_fee: Number(e.target.value) || 0 }))} /></FormField>
              <FormField label="Max Users" htmlFor="pl-mu"><ErpInput id="pl-mu" type="number" readOnly={planReadOnly} value={String(planForm.max_users ?? 5)} onChange={(e) => setPlanForm((p) => ({ ...p, max_users: Number(e.target.value) || 5 }))} /></FormField>
              <FormField label="Validity Days" htmlFor="pl-vd"><ErpInput id="pl-vd" type="number" readOnly={planReadOnly} value={String(planForm.validity_days ?? 365)} onChange={(e) => setPlanForm((p) => ({ ...p, validity_days: Number(e.target.value) || 365 }))} /></FormField>
              <FormField label="Display Order" htmlFor="pl-do"><ErpInput id="pl-do" type="number" readOnly={planReadOnly} value={String(planForm.display_order ?? 1)} onChange={(e) => setPlanForm((p) => ({ ...p, display_order: Number(e.target.value) || 1 }))} /></FormField>
              <div className="flex items-end pb-1">
                <ErpToggleSwitch checked={planForm.is_active !== false} disabled={planReadOnly} onChange={(v) => setPlanForm((p) => ({ ...p, is_active: v }))} label="Active Plan" tone="success" />
              </div>
            </div>
            <ModuleTogglePanel selected={new Set(planFeatures)} onChange={setPlanFeatures} readOnly={planReadOnly} />
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setPlanForm(null)}>{planReadOnly ? 'Close' : 'Cancel'}</ErpButton>
              {!planReadOnly ? <ErpButton type="submit" roleVariant="save" disabled={savePlanMut.isPending}>Save Plan</ErpButton> : null}
            </div>
          </form>
        ) : null}
      </ModalFrame>

      {/* Commercial & Platform Security Settings Modal (Full Fields) */}
      <ModalFrame open={commOpen} size="xl" title="Commercial & Platform Security Settings" icon="settings" onClose={() => setCommOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => { e.preventDefault(); postMut.mutate({ url: '/api/license/registry/commercial-settings', body: commForm }); setCommOpen(false); }}>
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={`Ed25519 Signing Key: ${commQ.data?.signingKeyConfigured ? 'CONFIGURED' : 'MISSING'}`} tone={commQ.data?.signingKeyConfigured ? 'success' : 'danger'} />
            <StatusBadge status={`PQC ML-DSA-65: ${commQ.data?.pqcSigningKeyConfigured ? 'ACTIVE' : 'OFF'}`} tone={commQ.data?.pqcSigningKeyConfigured ? 'success' : 'warning'} />
            {commQ.data?.pqcRequired ? <StatusBadge status="PQC REQUIRED" tone="danger" /> : null}
            {commQ.data?.signingKeySource ? <StatusBadge status={`Source: ${commQ.data.signingKeySource}`} tone="info" /> : null}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <FormField label="Support Phone" required htmlFor="cs-ph"><ErpInput id="cs-ph" value={commForm.supportPhone ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, supportPhone: e.target.value }))} /></FormField>
            <FormField label="Support Email" htmlFor="cs-em"><ErpInput id="cs-em" value={commForm.supportEmail ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, supportEmail: e.target.value }))} /></FormField>
            <FormField label="UPI VPA" required htmlFor="cs-uv"><ErpInput id="cs-uv" value={commForm.upiVpa ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, upiVpa: e.target.value }))} /></FormField>
            <FormField label="Payee Name" htmlFor="cs-pn"><ErpInput id="cs-pn" value={commForm.payeeName ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, payeeName: e.target.value }))} /></FormField>
            <FormField label="Server Public URL" required htmlFor="cs-su"><ErpInput id="cs-su" value={commForm.serverPublicUrl ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, serverPublicUrl: e.target.value }))} /></FormField>
            <FormField label="GST Rate (%)" htmlFor="cs-gr"><ErpInput id="cs-gr" type="number" value={String(commForm.gstRate ?? 18)} onChange={(e) => setCommForm((p) => ({ ...p, gstRate: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="Oracle PROD URL" htmlFor="cs-op"><ErpInput id="cs-op" value={commForm.oracleProdUrl ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, oracleProdUrl: e.target.value }))} /></FormField>
            <FormField label="Oracle UAT URL" htmlFor="cs-ou"><ErpInput id="cs-ou" value={commForm.oracleUatUrl ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, oracleUatUrl: e.target.value }))} /></FormField>
            <FormField label="Super Admin Email" htmlFor="cs-se"><ErpInput id="cs-se" value={commForm.superAdminEmail ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, superAdminEmail: e.target.value }))} /></FormField>
            <FormField label="Super Admin WhatsApp" htmlFor="cs-sw"><ErpInput id="cs-sw" value={commForm.superAdminWhatsapp ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, superAdminWhatsapp: e.target.value }))} /></FormField>
            <FormField label="Ed25519 Private Key (write-only)" htmlFor="cs-ek"><ErpInput id="cs-ek" type="password" placeholder="Leave blank to keep existing" value={commForm.signingPrivateKey ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, signingPrivateKey: e.target.value }))} /></FormField>
            <FormField label="ML-DSA-65 Private Key (write-only)" htmlFor="cs-pk"><ErpInput id="cs-pk" type="password" placeholder="Leave blank to keep existing" value={commForm.pqcSigningPrivateKey ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, pqcSigningPrivateKey: e.target.value }))} /></FormField>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <FormField label="WhatsApp Lead Template" htmlFor="cs-wl"><ErpTextarea id="cs-wl" value={commForm.whatsappTemplateLead ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, whatsappTemplateLead: e.target.value }))} /></FormField>
            <FormField label="WhatsApp License Issued Template" htmlFor="cs-wi"><ErpTextarea id="cs-wi" value={commForm.whatsappTemplateIssued ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, whatsappTemplateIssued: e.target.value }))} /></FormField>
          </div>
          {commQ.data?.signingKeyStorageHint ? <div className="erp-fg-neutral">{commQ.data.signingKeyStorageHint}</div> : null}
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setCommOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save Commercial Settings</ErpButton></div>
        </form>
      </ModalFrame>
      <CompanyWorkstationsModal open={workstationsOpen} onClose={() => setWorkstationsOpen(false)} />
    </div>
  );
}
