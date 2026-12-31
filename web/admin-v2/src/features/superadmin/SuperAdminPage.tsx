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
import { KpiCardRow } from '../../components/erp/KpiCardRow';
import { useToast } from '../../components/erp/ToastProvider';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { apiRequest, downloadAuthenticatedFile } from '../../core/api/httpClient';
import type {
  ClientUserActivityRow,
  CommercialSettingsDto,
  CompanyWorkstationsDto,
  RegistryClientRow,
  RegistryLeadRow,
  RegistryPlanRow,
  RegistryStatsDto,
  RemoteAccessStatusDto,
  ServerTelemetryDto,
} from '../../core/api/superAdminTypes';
import { formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';
import { useAuth } from '../../core/auth/permissions';

export type SaViewKey = 'CLIENTS' | 'REMOTE' | 'TELEMETRY';
type RegistryTab = 'CLIENTS' | 'LEADS' | 'PLANS';

function fmtBytes(bytes?: number): string {
  const b = Number(bytes ?? 0);
  if (b <= 0) return '—';
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function SuperAdminPage({ initialView = 'CLIENTS' }: { initialView?: SaViewKey }) {
  const [view, setView] = useState<SaViewKey>(initialView);
  const [tab, setTab] = useState<RegistryTab>('CLIENTS');
  const [clientSearch, setClientSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [leadSearch, setLeadSearch] = useState('');
  const [leadStatus, setLeadStatus] = useState('');

  // Modals
  const [clientForm, setClientForm] = useState<Record<string, string | number | boolean> | null>(null);
  const [renewTarget, setRenewTarget] = useState<RegistryClientRow | null>(null);
  const [renewDays, setRenewDays] = useState('365');
  const [renewUtr, setRenewUtr] = useState('');
  const [renewAmount, setRenewAmount] = useState('');
  const [urlTarget, setUrlTarget] = useState<RegistryClientRow | null>(null);
  const [urlVal, setUrlVal] = useState('');
  const [urlPinned, setUrlPinned] = useState(false);
  const [confirmOp, setConfirmOp] = useState<{ kind: 'REVOKE' | 'DELETE'; client: RegistryClientRow } | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [wsTarget, setWsTarget] = useState<RegistryClientRow | null>(null);
  const [usersTarget, setUsersTarget] = useState<RegistryClientRow | null>(null);
  const [adminTarget, setAdminTarget] = useState<RegistryClientRow | null>(null);
  const [adminForm, setAdminForm] = useState({ fullName: '', email: '', phone: '', username: '' });
  const [approveLead, setApproveLead] = useState<RegistryLeadRow | null>(null);
  const [approveTier, setApproveTier] = useState('ENTERPRISE');
  const [approveDays, setApproveDays] = useState('365');
  const [rejectLead, setRejectLead] = useState<RegistryLeadRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [planForm, setPlanForm] = useState<RegistryPlanRow | null>(null);
  const [commOpen, setCommOpen] = useState(false);
  const [detailClient, setDetailClient] = useState<RegistryClientRow | null>(null);
  const [detailLead, setDetailLead] = useState<RegistryLeadRow | null>(null);
  const [modeFilter, setModeFilter] = useState('');
  const [commForm, setCommForm] = useState<CommercialSettingsDto>({});

  const { pushToast } = useToast();
  const qc = useQueryClient();
  const { isSuperAdmin, isAdmin } = useAuth();

  // ---- Queries ----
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
      if (clientSearch.trim()) p.set('query', clientSearch.trim());
      if (statusFilter) p.set('status', statusFilter);
      const qs = p.toString();
      const res = await apiRequest<RegistryClientRow[]>(`/api/license/registry/clients${qs ? `?${qs}` : ''}`, { signal });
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
    queryKey: ['license', 'registry', 'commercial-settings'],
    enabled: commOpen && isSuperAdmin,
    queryFn: async ({ signal }) => {
      const res = await apiRequest<CommercialSettingsDto>('/api/license/registry/commercial-settings', { signal });
      const d = res.data ?? {};
      setCommForm(d);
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
    queryKey: ['license', 'registry', 'users', usersTarget?.machine_id],
    enabled: Boolean(usersTarget?.machine_id),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<ClientUserActivityRow[]>(
        `/api/license/registry/clients/${encodeURIComponent(usersTarget?.machine_id ?? '')}/users?viewMode=SUMMARY`,
        { signal }
      );
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const remoteQ = useQuery({
    queryKey: ['remote-access', 'status'],
    enabled: view === 'REMOTE',
    refetchInterval: view === 'REMOTE' ? 5_000 : false,
    queryFn: async ({ signal }) => (await apiRequest<RemoteAccessStatusDto>('/api/remote-access/status', { signal })).data,
  });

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
      pushToast({ tone: 'success', title: String(res.data?.message ?? 'Action Completed') });
      void qc.invalidateQueries({ queryKey: ['license'] });
      void qc.invalidateQueries({ queryKey: ['remote-access'] });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Action Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  const saveClientMut = useMutation({
    mutationFn: async () => {
      if (!clientForm) throw new Error('Missing form');
      return apiRequest('/api/license/registry/clients', { method: 'POST', body: clientForm });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Client Saved & License Signed' });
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
          maxUsers: Number(planForm.max_users ?? 5),
          annualFee: Number(planForm.annual_fee ?? 0),
          validityDays: Number(planForm.validity_days ?? 365),
          features: planForm.features ?? '',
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

  const leads = leadsQ.data ?? [];
  const pendingLeadsCount = leads.filter((l) => (l.status ?? 'PENDING').toUpperCase() === 'PENDING').length;

  const filteredLeads = useMemo(() => {
    const q = leadSearch.trim().toLowerCase();
    return leads.filter((l) => {
      if (leadStatus && (l.status ?? '').toUpperCase() !== leadStatus) return false;
      if (!q) return true;
      return `${l.company_name ?? ''} ${l.machine_id ?? ''} ${l.contact_person ?? ''} ${l.phone ?? ''} ${l.utr_reference ?? ''}`.toLowerCase().includes(q);
    });
  }, [leads, leadSearch, leadStatus]);

  const clientCols = useMemo<ColumnDef<RegistryClientRow>[]>(() => [
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} tone={row.original.status === 'ACTIVE' ? 'success' : row.original.status === 'REVOKED' ? 'danger' : 'warning'} />, meta: { align: 'center' } },
    {
      id: 'company',
      header: 'Company & Code',
      cell: ({ row }) => (
        <div>
          <div className="font-bold">{row.original.company_name || `Client #${row.original.id}`}</div>
          <div className="text-xs erp-mono erp-fg-neutral">{row.original.company_code || '—'}</div>
        </div>
      ),
    },
    {
      id: 'tier',
      header: 'Plan & Mode',
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5 items-center">
          <StatusBadge status={row.original.tier || 'STANDARD'} tone="indigo" />
          <span className="text-xs erp-fg-neutral">{row.original.is_purchased ? 'PURCHASED' : 'TRIAL'}</span>
        </div>
      ),
      meta: { align: 'center' },
    },
    {
      accessorKey: 'machine_id',
      header: 'Primary Machine ID',
      cell: ({ row }) => <span className="erp-mono erp-fg-primary">{row.original.machine_id || '—'}</span>,
    },
    {
      id: 'machines',
      header: 'Seats / Machines',
      cell: ({ row }) => (
        <ErpButton size="sm" roleVariant="ghost" onClick={() => setUsersTarget(row.original)}>
          <span className="erp-mono">
            {row.original.active_users_count ?? 0} online • {row.original.active_machines_count ?? 0}/{row.original.max_users ?? 0}
          </span>
        </ErpButton>
      ),
      meta: { align: 'center' },
    },
    {
      id: 'mode',
      header: 'Mode & URL',
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5 items-center text-xs">
          <StatusBadge status={row.original.allowed_deployment_modes || 'ALL_MODES'} tone="teal" />
          {row.original.remote_url ? <span className="erp-mono erp-fg-primary">{row.original.remote_url}</span> : <span className="erp-fg-neutral">—</span>}
        </div>
      ),
      meta: { align: 'center' },
    },
    {
      id: 'contact',
      header: 'Contact & Phone',
      cell: ({ row }) => (
        <div className="text-xs">
          <div>{row.original.contact_person || '—'}</div>
          <div className="erp-fg-neutral">{row.original.phone || '—'}</div>
        </div>
      ),
    },
    { accessorKey: 'annual_fee', header: 'Annual Fee (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(Number(row.original.annual_fee ?? 0))}</span>, meta: { align: 'right' } },
    { accessorKey: 'valid_until', header: 'Valid Until', cell: ({ row }) => <span className="erp-mono">{row.original.valid_until || '—'}</span> },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const c = row.original;
        return (
          <ActionMenu items={[
            { id: 'ws', label: 'View Workstations', icon: 'company', onSelect: () => setWsTarget(c) },
            { id: 'usr', label: 'Live Users & Work Hours', icon: 'customer', onSelect: () => setUsersTarget(c) },
            { id: 'adm', label: 'Provision Company Admin', icon: 'userCheck', onSelect: () => { setAdminTarget(c); setAdminForm({ fullName: c.contact_person ?? '', email: c.email ?? '', phone: c.phone ?? '', username: '' }); } },
            { id: 'url', label: 'Update Shared Base URL', icon: 'link', onSelect: () => { setUrlTarget(c); setUrlVal(c.remote_url ?? ''); setUrlPinned(Boolean(c.url_pinned)); } },
            { id: 'rel', label: 'Release Primary Seat', icon: 'return', onSelect: () => { if (c.machine_id && window.confirm(`Release seat for ${c.machine_id}?`)) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(c.machine_id)}/release` }); } },
            { id: 'edit', label: 'Edit Plan & License', icon: 'edit', dividerBefore: true, onSelect: () => setClientForm({ id: c.id, companyName: c.company_name ?? '', companyCode: c.company_code ?? '', machineId: c.machine_id ?? '', contactPerson: c.contact_person ?? '', phone: c.phone ?? '', email: c.email ?? '', tier: c.tier ?? 'ENTERPRISE', maxUsers: Number(c.max_users ?? 5), annualFee: Number(c.annual_fee ?? 0), days: 365, preserveValidity: true, isPurchased: Boolean(c.is_purchased), urlPinned: Boolean(c.url_pinned), remoteUrl: c.remote_url ?? '', allowedDeploymentModes: c.allowed_deployment_modes ?? 'ALL_MODES', features: c.features ?? '', notes: c.notes ?? '' }) },
            { id: 'ren1', label: 'Renew (+1 Year)', icon: 'refresh', onSelect: () => { if (window.confirm(`Renew ${c.company_name} for +365 days?`)) postMut.mutate({ url: `/api/license/registry/renew/${c.id}`, body: { days: 365, utrReference: '', amountPaid: Number(c.annual_fee ?? 0) } }); } },
            { id: 'ren', label: 'Custom Renewal Days...', icon: 'refresh', onSelect: () => { setRenewTarget(c); setRenewDays('365'); setRenewUtr(''); setRenewAmount(String(c.annual_fee ?? 0)); } },
            { id: 'tok', label: 'Copy License Token', icon: 'duplicate', onSelect: () => { if (c.license_payload_enc) { void navigator.clipboard?.writeText(c.license_payload_enc); pushToast({ tone: 'success', title: 'License token copied' }); } else { pushToast({ tone: 'warning', title: 'No signed token present' }); } } },
            { id: 'dl', label: 'Download .jlic', icon: 'export', onSelect: () => { void downloadAuthenticatedFile(`/api/license/registry/download/${c.id}`, `${(c.company_code || c.company_name || 'license').replace(/[^a-zA-Z0-9_-]/g, '_')}.jlic`); } },
            { id: 'em', label: 'Send via Email', icon: 'email', onSelect: () => postMut.mutate({ url: `/api/license/registry/clients/${c.id}/dispatch-email` }) },
            { id: 'wa', label: 'Send via WhatsApp', icon: 'whatsapp', onSelect: () => postMut.mutate({ url: `/api/license/registry/clients/${c.id}/dispatch-whatsapp` }) },
            { id: 'all', label: 'Multi-Channel Dispatch', icon: 'send', onSelect: () => postMut.mutate({ url: `/api/license/registry/clients/${c.id}/dispatch` }) },
            { id: 'kick', label: 'Kick All Active Users', icon: 'cancel', dividerBefore: true, onSelect: () => { if (c.machine_id && window.confirm(`Kick all active sessions for ${c.company_name}?`)) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(c.machine_id)}/users/ALL/kick` }); } },
            { id: 'rev', label: 'Revoke License', icon: 'lock', onSelect: () => { setConfirmOp({ kind: 'REVOKE', client: c }); setConfirmText(''); } },
            { id: 'del', label: 'Delete Client', icon: 'delete', onSelect: () => { setConfirmOp({ kind: 'DELETE', client: c }); setConfirmText(''); } },
          ]} />
        );
      },
      meta: { align: 'center' },
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  ], []);

  const leadCols = useMemo<ColumnDef<RegistryLeadRow>[]>(() => [
    { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'PENDING'} tone={row.original.status === 'APPROVED' ? 'success' : row.original.status === 'REJECTED' ? 'danger' : 'warning'} />, meta: { align: 'center' } },
    { accessorKey: 'company_name', header: 'Company Name', cell: ({ row }) => <span className="font-bold">{row.original.company_name || '—'}</span> },
    { accessorKey: 'machine_id', header: 'Machine ID', cell: ({ row }) => <span className="erp-mono erp-fg-primary">{row.original.machine_id || '—'}</span> },
    { accessorKey: 'contact_person', header: 'Contact' },
    { accessorKey: 'phone', header: 'Phone' },
    { accessorKey: 'requested_tier', header: 'Requested Tier', cell: ({ row }) => <StatusBadge status={row.original.requested_tier || 'STANDARD'} tone="indigo" />, meta: { align: 'center' } },
    { accessorKey: 'utr_reference', header: 'UTR Ref', cell: ({ row }) => <span className="erp-mono">{row.original.utr_reference || '—'}</span> },
    { accessorKey: 'payment_amount', header: 'Amount (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(Number(row.original.payment_amount ?? 0))}</span>, meta: { align: 'right' } },
    { accessorKey: 'created_at', header: 'Submitted', cell: ({ row }) => formatBusinessDateTime(row.original.created_at) },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => {
        const l = row.original;
        const isPending = (l.status ?? 'PENDING').toUpperCase() === 'PENDING';
        return (
          <ActionMenu items={[
            { id: 'view', label: 'View Details', icon: 'view', onSelect: () => setDetailLead(l) },
            { id: 'copy', label: 'Copy Machine ID', icon: 'duplicate', onSelect: () => { if (l.machine_id) { void navigator.clipboard?.writeText(l.machine_id); pushToast({ tone: 'success', title: 'Machine ID copied' }); } } },
            { id: 'app', label: 'Approve & Issue', icon: 'approve', disabled: !isPending, dividerBefore: true, onSelect: () => { setApproveLead(l); setApproveTier(l.requested_tier || 'ENTERPRISE'); setApproveDays(String(l.requested_days || 365)); } },
            { id: 'rej', label: 'Reject Lead', icon: 'reject', disabled: !isPending, onSelect: () => { setRejectLead(l); setRejectReason(''); } },
            { id: 'del', label: 'Delete Lead', icon: 'delete', dividerBefore: true, onSelect: () => { if (window.confirm(`Delete lead "${l.company_name}"?`)) postMut.mutate({ url: `/api/license/registry/leads/${l.id}`, method: 'DELETE' }); } },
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
    { accessorKey: 'annual_fee', header: 'Annual Price (₹)', cell: ({ row }) => <span className="erp-mono">{formatInr(Number(row.original.annual_fee ?? 0))}</span>, meta: { align: 'right' } },
    { accessorKey: 'max_users', header: 'Max Users', meta: { align: 'center' } },
    { accessorKey: 'validity_days', header: 'Validity Days', meta: { align: 'center' } },
    { accessorKey: 'is_active', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.is_active === false ? 'INACTIVE' : 'ACTIVE'} tone={row.original.is_active === false ? 'danger' : 'success'} />, meta: { align: 'center' } },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <ActionMenu items={[
          { id: 'edit', label: 'Edit Plan', icon: 'edit', onSelect: () => setPlanForm(row.original) },
          { id: 'del', label: 'Delete Plan', icon: 'delete', dividerBefore: true, onSelect: () => postMut.mutate({ url: `/api/license/registry/plans/${row.original.id}`, method: 'DELETE' }) },
        ]} />
      ),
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
            <div className="text-xs erp-fg-neutral">1:1 Jasvi-Desktop Super Admin Control Plane (exact snake_case / camelCase contracts)</div>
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
                <ErpButton size="sm" roleVariant="secondary" icon="warning" onClick={() => postMut.mutate({ url: '/api/license/registry/watchdog/run' })}>Run Expiry Watchdog</ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="security" onClick={() => postMut.mutate({ url: '/api/license/super/test-rogue-alert' })}>Test Rogue Alert</ErpButton>
                <ErpButton size="sm" roleVariant="secondary" icon="settings" onClick={() => setCommOpen(true)}>Commercial Settings</ErpButton>
                {tab === 'PLANS' ? (
                  <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setPlanForm({ tier_code: '', plan_name: '', max_users: 5, annual_fee: 15000, validity_days: 365, is_active: true })}>Add Plan</ErpButton>
                ) : (
                  <ErpButton size="sm" roleVariant="create" icon="create" onClick={() => setClientForm({ companyName: '', machineId: '', contactPerson: '', phone: '', email: '', tier: 'ENTERPRISE', maxUsers: 5, annualFee: 15000, days: 365, isPurchased: true, urlPinned: false, allowedDeploymentModes: 'ALL_MODES', autoCreateAdmin: true })}>Register Client</ErpButton>
                )}
              </div>
            </div>

            <KpiCardRow items={[
              { id: 'tot', label: 'Registered Clients', value: String(statsQ.data?.totalClients ?? 0), icon: 'company', tone: 'primary' },
              { id: 'act', label: 'Active Subscriptions', value: String(statsQ.data?.activeClients ?? 0), icon: 'approve', tone: 'success' },
              { id: 'ldg', label: 'Pending Leads', value: String(pendingLeadsCount), icon: 'clock', tone: 'warning', sublabel: `Expiring: ${statsQ.data?.expiringClients ?? 0}` },
              { id: 'arr', label: 'Annual Recurring Rev', value: formatInr(Number(statsQ.data?.arr ?? 0)), icon: 'amount', tone: 'teal' },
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
                  </ErpSelect>
                  <ErpButton size="sm" roleVariant="secondary" icon="filter" onClick={() => { setClientSearch(''); setStatusFilter(''); setModeFilter(''); }}>Reset</ErpButton>
                  <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void clientsQ.refetch()}>Refresh</ErpButton>
                </div>
                {clientsQ.error instanceof Error ? <div className="erp-card p-3 erp-tone-danger text-xs font-semibold">{clientsQ.error.message}</div> : null}
                <ErpDataTable
                  data={(clientsQ.data ?? []).filter((c) => !modeFilter || (c.allowed_deployment_modes || 'ALL_MODES') === modeFilter)}
                  columns={clientCols}
                  isLoading={clientsQ.isLoading}
                  onRowClick={(c) => setDetailClient(c)}
                  emptyMessage="No clients found."
                />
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
                </div>
                <ErpDataTable data={filteredLeads} columns={leadCols} isLoading={leadsQ.isLoading} onRowClick={(l) => setDetailLead(l)} emptyMessage="No inbound licensing leads." />
              </div>
            ) : (
              <ErpDataTable data={(plansQ.data ?? []).map((p, i) => ({ ...p, id: p.id ?? i }))} columns={planCols} isLoading={plansQ.isLoading} onRowClick={(p) => setPlanForm(p)} emptyMessage="No subscription plans found." />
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
              <span className="text-xs erp-fg-neutral">Port: <strong className="erp-mono">{r?.port ?? '—'}</strong> • Uptime: <strong className="erp-mono">{r?.uptimeSeconds ?? 0}s</strong></span>
            </div>
            <div className="flex gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => void remoteQ.refetch()}>Refresh</ErpButton>
              <ErpButton size="sm" roleVariant="save" icon="link" onClick={() => postMut.mutate({ url: '/api/remote-access/start' })}>Start Tunnel</ErpButton>
              <ErpButton size="sm" roleVariant="delete" icon="cancel" onClick={() => postMut.mutate({ url: '/api/remote-access/stop' })}>Stop Tunnel</ErpButton>
            </div>
          </div>
          {r?.error ? <div className="erp-card p-3 erp-tone-warning text-xs font-semibold">{r.error}</div> : null}
          <div className="erp-card p-3 text-xs">
            <span className="erp-fg-neutral font-semibold">Live Tunnel URL: </span>
            <span className="erp-mono font-bold erp-fg-primary">{r?.liveUrl || r?.url || 'No active ad-hoc tunnel (disabled automatically on cloud UAT/PROD deployments)'}</span>
          </div>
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

      {/* Register / Edit Client Modal */}
      <ModalFrame open={Boolean(clientForm)} size="lg" title={clientForm?.id ? 'Edit Client Plan & License' : 'Register New Client'} icon="company" onClose={() => setClientForm(null)}>
        {clientForm ? (
          <form className="space-y-3" onSubmit={(e: FormEvent) => { e.preventDefault(); saveClientMut.mutate(); }}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <FormField label="Company Name" required htmlFor="sc-cn"><ErpInput id="sc-cn" value={String(clientForm.companyName ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, companyName: e.target.value }))} /></FormField>
              <FormField label="Company Code" htmlFor="sc-cc"><ErpInput id="sc-cc" value={String(clientForm.companyCode ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, companyCode: e.target.value.toUpperCase() }))} /></FormField>
              <FormField label="Machine ID" required htmlFor="sc-mid"><ErpInput id="sc-mid" readOnly={Boolean(clientForm.id)} value={String(clientForm.machineId ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, machineId: e.target.value }))} /></FormField>
              <FormField label="Tier" htmlFor="sc-tr"><ErpInput id="sc-tr" value={String(clientForm.tier ?? 'ENTERPRISE')} onChange={(e) => setClientForm((p) => ({ ...p, tier: e.target.value }))} /></FormField>
              <FormField label="Deployment Mode" htmlFor="sc-dm">
                <ErpSelect id="sc-dm" value={String(clientForm.allowedDeploymentModes ?? 'ALL_MODES')} onChange={(e) => setClientForm((p) => ({ ...p, allowedDeploymentModes: e.target.value }))}>
                  <option value="ALL_MODES">ALL_MODES</option>
                  <option value="LAN_SHARED">LAN_SHARED</option>
                  <option value="LOCAL_ONLY">LOCAL_ONLY</option>
                </ErpSelect>
              </FormField>
              <FormField label="Shared Base URL" htmlFor="sc-ru"><ErpInput id="sc-ru" value={String(clientForm.remoteUrl ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, remoteUrl: e.target.value }))} /></FormField>
              <FormField label="Contact Person" htmlFor="sc-cp"><ErpInput id="sc-cp" value={String(clientForm.contactPerson ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, contactPerson: e.target.value }))} /></FormField>
              <FormField label="Phone" htmlFor="sc-ph"><ErpInput id="sc-ph" value={String(clientForm.phone ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, phone: e.target.value }))} /></FormField>
              <FormField label="Email" htmlFor="sc-em"><ErpInput id="sc-em" type="email" value={String(clientForm.email ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, email: e.target.value }))} /></FormField>
              <FormField label="Max Users" htmlFor="sc-mu"><ErpInput id="sc-mu" type="number" value={String(clientForm.maxUsers ?? 5)} onChange={(e) => setClientForm((p) => ({ ...p, maxUsers: Number(e.target.value) || 5 }))} /></FormField>
              <FormField label="Annual Fee (₹)" htmlFor="sc-af"><ErpInput id="sc-af" type="number" value={String(clientForm.annualFee ?? 0)} onChange={(e) => setClientForm((p) => ({ ...p, annualFee: Number(e.target.value) || 0 }))} /></FormField>
              <FormField label="Validity Days" htmlFor="sc-dy"><ErpInput id="sc-dy" type="number" value={String(clientForm.days ?? 365)} onChange={(e) => setClientForm((p) => ({ ...p, days: Number(e.target.value) || 365 }))} /></FormField>
            </div>
            <div className="flex flex-wrap gap-6">
              <ErpToggleSwitch checked={Boolean(clientForm.isPurchased)} onChange={(v) => setClientForm((p) => ({ ...p, isPurchased: v }))} label="Purchased License" tone="success" />
              <ErpToggleSwitch checked={Boolean(clientForm.urlPinned)} onChange={(v) => setClientForm((p) => ({ ...p, urlPinned: v }))} label="Lock / Pin Endpoint URL" tone="warning" />
            </div>
            <FormField label="Features / Enabled Modules (comma-separated)" htmlFor="sc-ft"><ErpInput id="sc-ft" value={String(clientForm.features ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, features: e.target.value }))} /></FormField>
            <FormField label="Notes" htmlFor="sc-nt"><ErpTextarea id="sc-nt" value={String(clientForm.notes ?? '')} onChange={(e) => setClientForm((p) => ({ ...p, notes: e.target.value }))} /></FormField>
            <div className="flex justify-end gap-2">
              <ErpButton roleVariant="ghost" onClick={() => setClientForm(null)}>Cancel</ErpButton>
              <ErpButton type="submit" roleVariant="save" disabled={saveClientMut.isPending}>Save &amp; Sign License</ErpButton>
            </div>
          </form>
        ) : null}
      </ModalFrame>

      {/* Renew Modal */}
      <ModalFrame open={Boolean(renewTarget)} title={`Renew License — ${renewTarget?.company_name ?? ''}`} icon="refresh" size="sm" onClose={() => setRenewTarget(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (renewTarget) { postMut.mutate({ url: `/api/license/registry/renew/${renewTarget.id}`, body: { days: Number(renewDays) || 365, utrReference: renewUtr, amountPaid: Number(renewAmount) || 0 } }); setRenewTarget(null); } }}>
          <FormField label="Renewal Days" htmlFor="rn-d"><ErpInput id="rn-d" type="number" value={renewDays} onChange={(e) => setRenewDays(e.target.value)} /></FormField>
          <FormField label="UTR Reference" htmlFor="rn-u"><ErpInput id="rn-u" value={renewUtr} onChange={(e) => setRenewUtr(e.target.value)} /></FormField>
          <FormField label="Amount Paid (₹)" htmlFor="rn-a"><ErpInput id="rn-a" type="number" value={renewAmount} onChange={(e) => setRenewAmount(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setRenewTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Renew</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Shared URL Modal */}
      <ModalFrame open={Boolean(urlTarget)} title={`Shared Base URL — ${urlTarget?.company_name ?? ''}`} icon="link" size="sm" onClose={() => setUrlTarget(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (urlTarget) { postMut.mutate({ url: `/api/license/registry/clients/${urlTarget.id}/shared-url`, body: { remoteUrl: urlVal, urlPinned, notifyAdmin: false } }); setUrlTarget(null); } }}>
          <FormField label="Remote / Shared Base URL" htmlFor="su-url"><ErpInput id="su-url" value={urlVal} onChange={(e) => setUrlVal(e.target.value)} /></FormField>
          <ErpToggleSwitch checked={urlPinned} onChange={setUrlPinned} label="Pin / Lock Endpoint URL" tone="warning" />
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

      {/* Provision Admin Modal */}
      <ModalFrame open={Boolean(adminTarget)} title={`Provision Admin — ${adminTarget?.company_name ?? ''}`} icon="userCheck" size="sm" onClose={() => setAdminTarget(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (adminTarget) { postMut.mutate({ url: `/api/license/registry/clients/${adminTarget.id}/provision-admin`, body: adminForm }); setAdminTarget(null); } }}>
          <FormField label="Full Name" htmlFor="pa-fn"><ErpInput id="pa-fn" value={adminForm.fullName} onChange={(e) => setAdminForm((p) => ({ ...p, fullName: e.target.value }))} /></FormField>
          <FormField label="Email" htmlFor="pa-em"><ErpInput id="pa-em" type="email" value={adminForm.email} onChange={(e) => setAdminForm((p) => ({ ...p, email: e.target.value }))} /></FormField>
          <FormField label="Phone" htmlFor="pa-ph"><ErpInput id="pa-ph" value={adminForm.phone} onChange={(e) => setAdminForm((p) => ({ ...p, phone: e.target.value }))} /></FormField>
          <FormField label="Username (optional)" htmlFor="pa-un"><ErpInput id="pa-un" value={adminForm.username} onChange={(e) => setAdminForm((p) => ({ ...p, username: e.target.value }))} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setAdminTarget(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Provision</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Workstations Modal */}
      <ModalFrame open={Boolean(wsTarget)} size="lg" title={`Workstations — ${wsTarget?.company_name ?? ''}`} subtitle={`Active ${wsQ.data?.activeCount ?? 0} / ${wsQ.data?.maxUsers ?? wsTarget?.max_users ?? 0}`} icon="company" onClose={() => setWsTarget(null)}>
        <ErpDataTable
          data={(wsQ.data?.workstations ?? []).map((w, i) => ({ ...w, id: w.id ?? i }))}
          columns={[
            { accessorKey: 'machine_id', header: 'Machine ID' },
            { accessorKey: 'client_platform', header: 'Platform' },
            { accessorKey: 'client_version', header: 'Version' },
            { accessorKey: 'last_username', header: 'Last User' },
            { accessorKey: 'last_ip', header: 'IP' },
            { accessorKey: 'status', header: 'Status', cell: ({ row }) => <StatusBadge status={row.original.status ?? 'ACTIVE'} />, meta: { align: 'center' } },
            { id: 'rel', header: 'Action', cell: ({ row }) => <ErpButton size="sm" roleVariant="delete" onClick={() => postMut.mutate({ url: `/api/license/company/workstations/${encodeURIComponent(row.original.machine_id)}/release?companyCode=${encodeURIComponent(wsTarget?.company_code ?? '')}` })}>Release</ErpButton>, meta: { align: 'center' } },
          ]}
        />
      </ModalFrame>

      {/* Live Users Activity Modal */}
      <ModalFrame open={Boolean(usersTarget)} size="xl" title={`Live Users & Work Hours — ${usersTarget?.company_name ?? ''}`} icon="customer" onClose={() => setUsersTarget(null)}>
        <ErpDataTable
          data={(usersQ.data ?? []).map((u, i) => ({ ...u, id: u.id ?? i }))}
          columns={[
            { accessorKey: 'username', header: 'Username' },
            { accessorKey: 'role_code', header: 'Role' },
            { accessorKey: 'is_active_now', header: 'Online', cell: ({ row }) => <StatusBadge status={row.original.is_active_now ? 'ONLINE' : 'OFFLINE'} tone={row.original.is_active_now ? 'success' : 'neutral'} />, meta: { align: 'center' } },
            { accessorKey: 'total_seconds_today', header: 'Today (min)', cell: ({ row }) => Math.round((row.original.total_seconds_today ?? 0) / 60), meta: { align: 'right' } },
            { accessorKey: 'days_active', header: 'Days Active', meta: { align: 'right' } },
            { accessorKey: 'session_count', header: 'Sessions', meta: { align: 'right' } },
            {
              id: 'act',
              header: 'Actions',
              cell: ({ row }) => (
                <ActionMenu items={[
                  { id: 'kick', label: 'Kick Session', icon: 'cancel', onSelect: () => { if (usersTarget?.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(usersTarget.machine_id)}/users/${encodeURIComponent(row.original.username)}/kick` }); } },
                  { id: 'lock', label: row.original.is_locked ? 'Unlock' : 'Lock', icon: 'lock', onSelect: () => { if (usersTarget?.machine_id) postMut.mutate({ url: `/api/license/registry/clients/${encodeURIComponent(usersTarget.machine_id)}/users/${encodeURIComponent(row.original.username)}/${row.original.is_locked ? 'unlock' : 'lock'}` }); } },
                ]} />
              ),
              meta: { align: 'center' },
            },
          ]}
        />
      </ModalFrame>

      {/* Approve / Reject Lead Modals */}
      <ModalFrame open={Boolean(approveLead)} title={`Approve Lead — ${approveLead?.company_name ?? ''}`} icon="approve" size="sm" onClose={() => setApproveLead(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (approveLead) { postMut.mutate({ url: `/api/license/registry/leads/${approveLead.id}/approve`, body: { tier: approveTier, days: Number(approveDays) || 365 } }); setApproveLead(null); } }}>
          <FormField label="Tier" htmlFor="al-t"><ErpInput id="al-t" value={approveTier} onChange={(e) => setApproveTier(e.target.value)} /></FormField>
          <FormField label="Validity Days" htmlFor="al-d"><ErpInput id="al-d" type="number" value={approveDays} onChange={(e) => setApproveDays(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setApproveLead(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Approve &amp; Issue</ErpButton></div>
        </form>
      </ModalFrame>

      <ModalFrame open={Boolean(rejectLead)} title={`Reject Lead — ${rejectLead?.company_name ?? ''}`} icon="reject" size="sm" onClose={() => setRejectLead(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (rejectLead) { postMut.mutate({ url: `/api/license/registry/leads/${rejectLead.id}/reject`, body: { reason: rejectReason } }); setRejectLead(null); } }}>
          <FormField label="Reason" required htmlFor="rl-r"><ErpTextarea id="rl-r" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setRejectLead(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="delete">Confirm Reject</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Plan Create/Edit Modal */}
      <ModalFrame open={Boolean(planForm)} title={planForm?.id ? 'Edit Subscription Plan' : 'New Subscription Plan'} icon="tag" size="sm" onClose={() => setPlanForm(null)}>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); savePlanMut.mutate(); }}>
          <FormField label="Tier Code" required htmlFor="pl-tc"><ErpInput id="pl-tc" value={planForm?.tier_code ?? ''} onChange={(e) => setPlanForm((p) => ({ ...p, tier_code: e.target.value }))} /></FormField>
          <FormField label="Plan Name" required htmlFor="pl-pn"><ErpInput id="pl-pn" value={planForm?.plan_name ?? ''} onChange={(e) => setPlanForm((p) => ({ ...p, plan_name: e.target.value }))} /></FormField>
          <div className="grid grid-cols-3 gap-2">
            <FormField label="Annual Fee" htmlFor="pl-af"><ErpInput id="pl-af" type="number" value={String(planForm?.annual_fee ?? 0)} onChange={(e) => setPlanForm((p) => ({ ...p, annual_fee: Number(e.target.value) || 0 }))} /></FormField>
            <FormField label="Max Users" htmlFor="pl-mu"><ErpInput id="pl-mu" type="number" value={String(planForm?.max_users ?? 5)} onChange={(e) => setPlanForm((p) => ({ ...p, max_users: Number(e.target.value) || 5 }))} /></FormField>
            <FormField label="Days" htmlFor="pl-vd"><ErpInput id="pl-vd" type="number" value={String(planForm?.validity_days ?? 365)} onChange={(e) => setPlanForm((p) => ({ ...p, validity_days: Number(e.target.value) || 365 }))} /></FormField>
          </div>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setPlanForm(null)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save Plan</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Commercial Settings Modal */}
      <ModalFrame open={commOpen} size="lg" title="Commercial & Platform Security Settings" icon="settings" onClose={() => setCommOpen(false)}>
        <form className="space-y-3 text-xs" onSubmit={(e) => { e.preventDefault(); postMut.mutate({ url: '/api/license/registry/commercial-settings', body: commForm }); setCommOpen(false); }}>
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={`Ed25519 Signing Key: ${commQ.data?.signingKeyConfigured ? 'CONFIGURED' : 'MISSING'}`} tone={commQ.data?.signingKeyConfigured ? 'success' : 'danger'} />
            <StatusBadge status={`PQC ML-DSA-65: ${commQ.data?.pqcSigningKeyConfigured ? 'ACTIVE' : 'OFF'}`} tone={commQ.data?.pqcSigningKeyConfigured ? 'success' : 'warning'} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <FormField label="Support Phone" htmlFor="cs-ph"><ErpInput id="cs-ph" value={commForm.supportPhone ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, supportPhone: e.target.value }))} /></FormField>
            <FormField label="Support Email" htmlFor="cs-em"><ErpInput id="cs-em" value={commForm.supportEmail ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, supportEmail: e.target.value }))} /></FormField>
            <FormField label="UPI VPA" htmlFor="cs-uv"><ErpInput id="cs-uv" value={commForm.upiVpa ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, upiVpa: e.target.value }))} /></FormField>
            <FormField label="Payee Name" htmlFor="cs-pn"><ErpInput id="cs-pn" value={commForm.payeeName ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, payeeName: e.target.value }))} /></FormField>
            <FormField label="Server Public URL" htmlFor="cs-su"><ErpInput id="cs-su" value={commForm.serverPublicUrl ?? ''} onChange={(e) => setCommForm((p) => ({ ...p, serverPublicUrl: e.target.value }))} /></FormField>
            <FormField label="GST Rate (%)" htmlFor="cs-gr"><ErpInput id="cs-gr" type="number" value={String(commForm.gstRate ?? 18)} onChange={(e) => setCommForm((p) => ({ ...p, gstRate: Number(e.target.value) || 0 }))} /></FormField>
          </div>
          <div className="flex justify-end gap-2"><ErpButton roleVariant="ghost" onClick={() => setCommOpen(false)}>Cancel</ErpButton><ErpButton type="submit" roleVariant="save">Save Commercial Settings</ErpButton></div>
        </form>
      </ModalFrame>

      {/* Single-Click Client Record & Action Hub */}
      <ModalFrame open={Boolean(detailClient)} size="lg" title={detailClient?.company_name ?? 'Client Details'} subtitle={detailClient?.company_code} icon="company" onClose={() => setDetailClient(null)}>
        {detailClient ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Status</div><div className="mt-1"><StatusBadge status={detailClient.status ?? 'ACTIVE'} /></div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Tier / Mode</div><div className="font-bold mt-1">{detailClient.tier} • {detailClient.allowed_deployment_modes || 'ALL_MODES'}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Valid Until</div><div className="erp-mono font-bold mt-1">{detailClient.valid_until || '—'}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Primary Machine ID</div><div className="erp-mono font-bold mt-1 break-all">{detailClient.machine_id || '—'}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Contact</div><div className="font-bold mt-1">{detailClient.contact_person || '—'} • {detailClient.phone || '—'}</div></div>
              <div className="erp-card p-2.5"><div className="erp-fg-neutral">Shared URL</div><div className="erp-mono mt-1 break-all">{detailClient.remote_url || '—'}</div></div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <ErpButton size="sm" roleVariant="secondary" icon="company" onClick={() => { setWsTarget(detailClient); setDetailClient(null); }}>Workstations</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="customer" onClick={() => { setUsersTarget(detailClient); setDetailClient(null); }}>Live Users</ErpButton>
              <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => { const c = detailClient; setDetailClient(null); setClientForm({ id: c.id, companyName: c.company_name ?? '', companyCode: c.company_code ?? '', machineId: c.machine_id ?? '', contactPerson: c.contact_person ?? '', phone: c.phone ?? '', email: c.email ?? '', tier: c.tier ?? 'ENTERPRISE', maxUsers: Number(c.max_users ?? 5), annualFee: Number(c.annual_fee ?? 0), days: 365, preserveValidity: true, isPurchased: Boolean(c.is_purchased), urlPinned: Boolean(c.url_pinned), remoteUrl: c.remote_url ?? '', allowedDeploymentModes: c.allowed_deployment_modes ?? 'ALL_MODES', features: c.features ?? '', notes: c.notes ?? '' }); }}>Edit License</ErpButton>
              <ErpButton size="sm" roleVariant="primary" icon="refresh" onClick={() => { setRenewTarget(detailClient); setRenewDays('365'); setRenewAmount(String(detailClient.annual_fee ?? 0)); setDetailClient(null); }}>Renew</ErpButton>
            </div>
          </div>
        ) : null}
      </ModalFrame>

      {/* Single-Click Lead Hub */}
      <ModalFrame open={Boolean(detailLead)} size="md" title={detailLead?.company_name ?? 'Lead Request'} icon="view" onClose={() => setDetailLead(null)}>
        {detailLead ? (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div className="erp-card p-2"><div className="erp-fg-neutral">Status</div><div className="mt-1"><StatusBadge status={detailLead.status ?? 'PENDING'} /></div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Requested Tier</div><div className="font-bold mt-1">{detailLead.requested_tier || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">Machine ID</div><div className="erp-mono mt-1 break-all">{detailLead.machine_id || '—'}</div></div>
              <div className="erp-card p-2"><div className="erp-fg-neutral">UTR / Amount</div><div className="erp-mono mt-1">{detailLead.utr_reference || '—'} • {formatInr(Number(detailLead.payment_amount ?? 0))}</div></div>
            </div>
            {(detailLead.status ?? 'PENDING').toUpperCase() === 'PENDING' ? (
              <div className="flex justify-end gap-2">
                <ErpButton size="sm" roleVariant="approve" icon="approve" onClick={() => { setApproveLead(detailLead); setApproveTier(detailLead.requested_tier || 'ENTERPRISE'); setApproveDays(String(detailLead.requested_days || 365)); setDetailLead(null); }}>Approve &amp; Issue</ErpButton>
                <ErpButton size="sm" roleVariant="reject" icon="reject" onClick={() => { setRejectLead(detailLead); setRejectReason(''); setDetailLead(null); }}>Reject</ErpButton>
              </div>
            ) : null}
          </div>
        ) : null}
      </ModalFrame>
    </div>
  );
}
