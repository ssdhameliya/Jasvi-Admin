import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ErpButton, ErpSelect, FormField, StatusBadge } from '../../components/erp/ErpControls';
import { ModalFrame } from '../../components/erp/dialogs/ErpModals';
import { useToast } from '../../components/erp/ToastProvider';
import { apiRequest } from '../../core/api/httpClient';
import {
  formatMachineId,
  formatWorkDuration,
  parseFeatureSet,
  type CommercialSettingsDto,
  type CompanyTemplateMappingRow,
  type RegistryClientRow,
  type RegistryLeadRow,
  type RegistryPlanRow,
  type TemplateCatalogItem,
} from '../../core/api/superAdminTypes';
import { PERMISSION_MODULES } from '../../core/auth/permissions';
import { formatBusinessDate, formatBusinessDateTime, formatInr } from '../../core/clock/businessClock';

function copyText(text: string, label: string, pushToast: ReturnType<typeof useToast>['pushToast']) {
  if (!text) return;
  void navigator.clipboard?.writeText(text);
  pushToast({ tone: 'success', title: `${label} Copied`, body: text });
}

function policyBadgeLabel(mode?: string): string {
  const m = (mode ?? 'ALL_MODES').toUpperCase();
  if (m === 'LOCAL_ONLY') return 'LOCAL ONLY';
  if (m === 'LAN_SHARED') return 'LAN SHARED';
  return 'ALL MODES';
}

export function ClientActionHubModal({
  client,
  comm,
  onClose,
  onLiveUsers,
  onWorkstations,
  onPermissionMatrix,
  onProvisionAdmin,
  onReleaseSeat,
  onUpdateUrl,
  onEditPlan,
  onLinkTemplates,
  onRenewOneYear,
  onCustomRenew,
  onWhatsApp,
  onEmail,
  onDispatchAll,
  onKickSessions,
  onRevoke,
  onDelete,
}: {
  client: RegistryClientRow | null;
  comm?: CommercialSettingsDto;
  onClose: () => void;
  onLiveUsers: (c: RegistryClientRow) => void;
  onWorkstations: (c: RegistryClientRow) => void;
  onPermissionMatrix: (c: RegistryClientRow) => void;
  onProvisionAdmin: (c: RegistryClientRow) => void;
  onReleaseSeat: (c: RegistryClientRow) => void;
  onUpdateUrl: (c: RegistryClientRow) => void;
  onEditPlan: (c: RegistryClientRow) => void;
  onLinkTemplates: (c: RegistryClientRow) => void;
  onRenewOneYear: (c: RegistryClientRow) => void;
  onCustomRenew: (c: RegistryClientRow) => void;
  onWhatsApp: (c: RegistryClientRow) => void;
  onEmail: (c: RegistryClientRow) => void;
  onDispatchAll: (c: RegistryClientRow) => void;
  onKickSessions: (c: RegistryClientRow) => void;
  onRevoke: (c: RegistryClientRow) => void;
  onDelete: (c: RegistryClientRow) => void;
}) {
  const { pushToast } = useToast();
  if (!client) return null;

  const formattedMid = formatMachineId(client.machine_id);
  const featCount = parseFeatureSet(client.features).size;
  const totalMods = PERMISSION_MODULES.length;
  const machineChips = (client.active_machine_ids_summary ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const [rawId, mode] = entry.split('|');
      return { rawId: (rawId ?? '').trim(), mode: (mode ?? '').trim() };
    })
    .filter((x) => x.rawId);

  const isLocalTunnel = Boolean(client.remote_url && /trycloudflare\.com|localhost|127\.0\.0\.1/i.test(client.remote_url));

  return (
    <ModalFrame
      open
      size="xl"
      title={`Client Record & Action Hub — ${client.company_name ?? `Client #${client.id}`}`}
      subtitle={`Company: ${client.company_name ?? '—'} [${client.company_code || 'PENDING'}] • Primary Machine: ${formattedMid}`}
      icon="company"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        {/* 1. Hero Badge Strip (6 elements) */}
        <div className="erp-card p-3 flex flex-wrap items-center gap-2">
          <strong className="text-sm mr-1">{client.company_name ?? '—'}</strong>
          <StatusBadge status={`Code: ${client.company_code || 'PENDING'}`} tone="info" />
          <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => copyText(client.machine_id ?? '', 'Machine ID', pushToast)}>
            Machine: {formattedMid}
          </ErpButton>
          <StatusBadge status={`Policy: ${policyBadgeLabel(client.allowed_deployment_modes)}`} tone="teal" />
          <StatusBadge status={`${client.tier || 'STANDARD'} • ${client.is_purchased ? 'Purchased' : 'Trial'}`} tone={client.is_purchased ? 'indigo' : 'warning'} />
          <StatusBadge status={client.status ?? 'ACTIVE'} tone={client.status === 'ACTIVE' ? 'success' : client.status === 'REVOKED' ? 'danger' : 'warning'} />
        </div>

        {/* 2. Detail Grid (7+ rows) */}
        <div className="erp-card p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <div className="erp-fg-neutral font-semibold">Contact Person</div>
            <div className="font-bold mt-0.5">{client.contact_person || '—'}</div>
            <div className="erp-mono erp-fg-teal">{client.phone || '—'}</div>
          </div>
          <div>
            <div className="erp-fg-neutral font-semibold">Email Address</div>
            <div className="font-bold mt-0.5 break-all">{client.email || '—'}</div>
          </div>
          <div>
            <div className="erp-fg-neutral font-semibold">Users &amp; Seats</div>
            <div className="font-bold erp-mono mt-0.5">
              {client.active_users_count ?? 0} Online • {client.registered_users_count ?? 0} / {client.max_users ?? 0} Users
            </div>
            <div className="erp-fg-neutral">Today: {formatWorkDuration(client.today_total_seconds)}</div>
          </div>
          <div>
            <div className="erp-fg-neutral font-semibold">Machines &amp; Modes</div>
            <div className="font-bold erp-mono mt-0.5">{client.active_machines_count ?? 0} Active</div>
            <div className="erp-fg-neutral">Local: {client.local_machines_count ?? 0} • Shared: {client.shared_machines_count ?? 0}</div>
          </div>

          <div>
            <div className="erp-fg-neutral font-semibold">Annual Pricing</div>
            <div className="font-bold erp-mono erp-fg-success mt-0.5">{formatInr(Number(client.annual_fee ?? 0))}</div>
            <div className="erp-fg-neutral">Valid until {client.valid_until ? formatBusinessDate(client.valid_until) : '—'}</div>
          </div>
          <div>
            <div className="erp-fg-neutral font-semibold">Licensed Modules</div>
            <div className="font-bold erp-mono erp-fg-purple mt-0.5">{featCount} / {totalMods} Active Modules</div>
          </div>
          <div>
            <div className="erp-fg-neutral font-semibold">Company Admins</div>
            <div className="font-bold mt-0.5 break-all">{client.company_admin_usernames || 'Not provisioned'}</div>
          </div>
          <div>
            <div className="erp-fg-neutral font-semibold">Build &amp; Heartbeat</div>
            <div className="font-bold erp-mono mt-0.5">{client.client_version || '—'}</div>
            <div className="erp-fg-neutral">{client.last_heartbeat_at ? formatBusinessDateTime(client.last_heartbeat_at) : 'No heartbeat'}</div>
          </div>

          <div>
            <div className="erp-fg-neutral font-semibold">Last PC Topology</div>
            <div className="font-bold mt-0.5">
              {client.deployment_mode || '—'} {client.workspace_type ? `• ${client.workspace_type}` : ''}
            </div>
            {client.shared_drive_workspace ? <div className="erp-fg-warning">{client.shared_drive_workspace}</div> : null}
          </div>
          <div>
            <div className="erp-fg-neutral font-semibold">Endpoint Lock</div>
            <div className="mt-0.5">
              <StatusBadge status={client.url_pinned ? 'PINNED / LOCKED' : 'AUTO / UNPINNED'} tone={client.url_pinned ? 'warning' : 'neutral'} />
            </div>
          </div>
          <div className="md:col-span-2">
            <div className="erp-fg-neutral font-semibold">Shared Base URL</div>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <span className="erp-mono font-bold erp-fg-primary break-all">{client.remote_url || 'No Tunnel Configured'}</span>
              {isLocalTunnel ? <StatusBadge status="Temporary Local Tunnel" tone="warning" /> : null}
              {client.remote_url ? (
                <>
                  <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => copyText(client.remote_url ?? '', 'Shared URL', pushToast)}>Copy</ErpButton>
                  <ErpButton size="sm" roleVariant="secondary" icon="link" onClick={() => window.open(client.remote_url, '_blank', 'noopener,noreferrer')}>Open</ErpButton>
                </>
              ) : null}
            </div>
          </div>

          {(comm?.oracleProdUrl || comm?.oracleUatUrl) ? (
            <div className="md:col-span-2 lg:col-span-4 flex flex-wrap items-center gap-2 pt-1">
              <span className="erp-fg-neutral font-semibold">Oracle VM Cloud:</span>
              {comm.oracleProdUrl ? (
                <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => copyText(comm.oracleProdUrl ?? '', 'Oracle PROD URL', pushToast)}>
                  PROD: {comm.oracleProdUrl}
                </ErpButton>
              ) : null}
              {comm.oracleUatUrl ? (
                <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => copyText(comm.oracleUatUrl ?? '', 'Oracle UAT URL', pushToast)}>
                  UAT: {comm.oracleUatUrl}
                </ErpButton>
              ) : null}
            </div>
          ) : null}

          {client.notes ? (
            <div className="md:col-span-2 lg:col-span-4 pt-1">
              <span className="erp-fg-neutral font-semibold">License Notes: </span>
              <span className="whitespace-pre-wrap">{client.notes}</span>
            </div>
          ) : null}
        </div>

        {/* 3. Registered Workstations Chip Strip */}
        {machineChips.length > 0 ? (
          <div className="erp-card p-3 space-y-2">
            <div className="font-bold erp-fg-indigo">Registered Workstations ({machineChips.length})</div>
            <div className="flex flex-wrap gap-1.5">
              {machineChips.map((mc) => {
                const isPrimary = (client.machine_id ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase() === mc.rawId.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
                return (
                  <ErpButton key={`${mc.rawId}-${mc.mode}`} size="sm" roleVariant="secondary" icon="duplicate" onClick={() => copyText(mc.rawId, 'Workstation ID', pushToast)}>
                    {formatMachineId(mc.rawId)} {mc.mode ? `(${mc.mode})` : ''} {isPrimary ? '(Primary)' : ''}
                  </ErpButton>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* 4. Categorized Action Toolbars (5 + 5 + 7 = 17 buttons) */}
        <div className="erp-card p-3 space-y-3">
          <div className="space-y-1.5">
            <div className="font-bold erp-fg-teal">Workstations, Access &amp; Admins</div>
            <div className="flex flex-wrap gap-1.5">
              <ErpButton size="sm" roleVariant="secondary" icon="activity" onClick={() => onLiveUsers(client)}>Live Telemetry</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="company" onClick={() => onWorkstations(client)}>View All Machines &amp; Mode</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="key" onClick={() => onPermissionMatrix(client)}>Permission Matrix</ErpButton>
              <ErpButton size="sm" roleVariant="approve" icon="userCheck" onClick={() => onProvisionAdmin(client)}>Create / View Admin</ErpButton>
              <ErpButton size="sm" roleVariant="warning" icon="refresh" onClick={() => onReleaseSeat(client)}>Release Seat</ErpButton>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-bold erp-fg-orange">Subscription, Endpoint &amp; Licensing</div>
            <div className="flex flex-wrap gap-1.5">
              <ErpButton size="sm" roleVariant="primary" icon="link" onClick={() => onUpdateUrl(client)}>Update Shared URL</ErpButton>
              <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => onEditPlan(client)}>Edit Plan &amp; Modules</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="layers" onClick={() => onLinkTemplates(client)}>Link Templates</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => onRenewOneYear(client)}>Renew (+1 Year)</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="calendar" onClick={() => onCustomRenew(client)}>Custom Days...</ErpButton>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="font-bold erp-fg-danger">Dispatch &amp; Security</div>
            <div className="flex flex-wrap gap-1.5">
              <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => copyText(client.machine_id ?? '', 'Machine ID', pushToast)}>Copy Machine ID</ErpButton>
              <ErpButton size="sm" roleVariant="approve" icon="whatsapp" onClick={() => onWhatsApp(client)}>WhatsApp</ErpButton>
              <ErpButton size="sm" roleVariant="primary" icon="email" onClick={() => onEmail(client)}>Email</ErpButton>
              <ErpButton size="sm" roleVariant="secondary" icon="send" onClick={() => onDispatchAll(client)}>All Channels</ErpButton>
              <ErpButton size="sm" roleVariant="warning" icon="cancel" onClick={() => onKickSessions(client)}>Kick Sessions</ErpButton>
              <ErpButton size="sm" roleVariant="delete" icon="lock" onClick={() => onRevoke(client)}>Revoke License</ErpButton>
              <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => onDelete(client)}>Delete Client</ErpButton>
            </div>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}

export function LeadActionHubModal({
  lead,
  onClose,
  onApprove,
  onReject,
  onWhatsApp,
  onEmail,
  onDelete,
}: {
  lead: RegistryLeadRow | null;
  onClose: () => void;
  onApprove: (l: RegistryLeadRow) => void;
  onReject: (l: RegistryLeadRow) => void;
  onWhatsApp: (l: RegistryLeadRow) => void;
  onEmail: (l: RegistryLeadRow) => void;
  onDelete: (l: RegistryLeadRow) => void;
}) {
  const { pushToast } = useToast();
  if (!lead) return null;
  const isPending = (lead.status ?? 'PENDING').toUpperCase() === 'PENDING';
  const formattedMid = formatMachineId(lead.machine_id);

  return (
    <ModalFrame open size="lg" title={`Lead Request & Action Hub — ${lead.company_name ?? `#${lead.id}`}`} icon="view" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div className="erp-card p-3 flex flex-wrap items-center gap-2">
          <strong className="text-sm">{lead.company_name ?? '—'}</strong>
          <StatusBadge status={`Requested: ${lead.requested_tier || 'STANDARD'}`} tone="indigo" />
          <StatusBadge status={lead.status ?? 'PENDING'} tone={isPending ? 'warning' : lead.status === 'APPROVED' ? 'success' : 'danger'} />
        </div>
        <div className="erp-card p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div><div className="erp-fg-neutral">Contact Person</div><div className="font-bold mt-0.5">{lead.contact_person || '—'}</div></div>
          <div><div className="erp-fg-neutral">Phone / WhatsApp</div><div className="erp-mono erp-fg-teal font-bold mt-0.5">{lead.phone || '—'}</div></div>
          <div><div className="erp-fg-neutral">Email Address</div><div className="font-bold mt-0.5 break-all">{lead.email || '—'}</div></div>
          <div><div className="erp-fg-neutral">Machine Hardware ID</div><div className="erp-mono erp-fg-primary font-bold mt-0.5">{formattedMid}</div></div>
          <div><div className="erp-fg-neutral">UTR / Payment Ref</div><div className="erp-mono font-bold mt-0.5">{lead.utr_reference || '—'}</div></div>
          <div><div className="erp-fg-neutral">Amount / Days</div><div className="erp-mono erp-fg-success font-bold mt-0.5">{formatInr(Number(lead.payment_amount ?? 0))} • {lead.requested_days ?? 365}d</div></div>
          <div className="sm:col-span-2 lg:col-span-3"><div className="erp-fg-neutral">Notes / Requirement</div><div className="mt-0.5 whitespace-pre-wrap">{lead.notes || '—'}</div></div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <ErpButton size="sm" roleVariant="approve" icon="approve" disabled={!isPending} onClick={() => onApprove(lead)}>Approve &amp; Issue License</ErpButton>
          <ErpButton size="sm" roleVariant="reject" icon="reject" disabled={!isPending} onClick={() => onReject(lead)}>Reject Request</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => copyText(formattedMid, 'Machine ID', pushToast)}>Copy Machine ID</ErpButton>
          <ErpButton size="sm" roleVariant="approve" icon="whatsapp" onClick={() => onWhatsApp(lead)}>Send WhatsApp</ErpButton>
          <ErpButton size="sm" roleVariant="primary" icon="email" onClick={() => onEmail(lead)}>Send Email</ErpButton>
          <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => onDelete(lead)}>Delete Lead</ErpButton>
        </div>
      </div>
    </ModalFrame>
  );
}

export function PlanActionHubModal({
  plan,
  onClose,
  onEdit,
  onViewDetails,
  onClone,
  onToggleActive,
  onDelete,
}: {
  plan: RegistryPlanRow | null;
  onClose: () => void;
  onEdit: (p: RegistryPlanRow) => void;
  onViewDetails: (p: RegistryPlanRow) => void;
  onClone: (p: RegistryPlanRow) => void;
  onToggleActive: (p: RegistryPlanRow) => void;
  onDelete: (p: RegistryPlanRow) => void;
}) {
  if (!plan) return null;
  const active = plan.is_active !== false;
  const count = parseFeatureSet(plan.features).size;
  return (
    <ModalFrame open size="md" title={`Subscription Plan & Action Hub — ${plan.plan_name ?? ''}`} icon="tag" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div className="erp-card p-3 flex flex-wrap items-center gap-2">
          <strong className="text-sm">{plan.plan_name}</strong>
          <StatusBadge status={`Code: ${plan.tier_code}`} tone="indigo" />
          <StatusBadge status={active ? 'ACTIVE' : 'INACTIVE'} tone={active ? 'success' : 'danger'} />
        </div>
        <div className="erp-card p-3 grid grid-cols-2 gap-3">
          <div><div className="erp-fg-neutral">Annual Price</div><div className="erp-mono font-bold erp-fg-success">{formatInr(Number(plan.annual_fee ?? 0))}</div></div>
          <div><div className="erp-fg-neutral">Workstation Seats</div><div className="erp-mono font-bold">{plan.max_users ?? 5} Users</div></div>
          <div><div className="erp-fg-neutral">Validity Period</div><div className="erp-mono font-bold">{plan.validity_days ?? 365} Days</div></div>
          <div><div className="erp-fg-neutral">Licensed Modules</div><div className="erp-mono font-bold erp-fg-purple">{count} / {PERMISSION_MODULES.length}</div></div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <ErpButton size="sm" roleVariant="edit" icon="edit" onClick={() => onEdit(plan)}>Edit Plan &amp; Modules</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="view" onClick={() => onViewDetails(plan)}>View Full Details</ErpButton>
          <ErpButton size="sm" roleVariant="secondary" icon="duplicate" onClick={() => onClone(plan)}>Clone Plan</ErpButton>
          <ErpButton size="sm" roleVariant="warning" icon="refresh" onClick={() => onToggleActive(plan)}>{active ? 'Deactivate' : 'Activate'}</ErpButton>
          <ErpButton size="sm" roleVariant="delete" icon="delete" onClick={() => onDelete(plan)}>Delete Plan</ErpButton>
        </div>
      </div>
    </ModalFrame>
  );
}

const TEMPLATE_GROUPS = [
  { key: 'SALES', label: 'Sales Tax Invoice', badge: 'SALES' },
  { key: 'PURCHASE', label: 'Purchase Order', badge: 'PURCHASE' },
  { key: 'QUOTATION', label: 'Commercial Quotation', badge: 'QUOTATION' },
  { key: 'RETURNS', label: 'Returns (Credit & Debit Notes)', badge: 'RETURNS' },
] as const;

const JASVI_DEFAULTS: Record<string, string> = {
  'SALES_PDF': 'Jasvi_Sale',
  'PURCHASE_PDF': 'Jasvi_Purchase',
  'QUOTATION_PDF': 'Jasvi_Quotation',
  'RETURNS_PDF': 'Jasvi_Return',
  'SALES_EXCEL': '',
  'PURCHASE_EXCEL': '',
  'QUOTATION_EXCEL': '',
  'RETURNS_EXCEL': '',
};

export function LinkTemplatesModal({
  client,
  onClose,
}: {
  client: RegistryClientRow | null;
  onClose: () => void;
}) {
  const { pushToast } = useToast();
  const [mappings, setMappings] = useState<Record<string, string>>({});

  const catalogQ = useQuery({
    queryKey: ['templates', 'catalog'],
    enabled: Boolean(client),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<TemplateCatalogItem[]>('/api/templates/catalog', { signal });
      return Array.isArray(res.data) ? res.data : [];
    },
  });

  const existingQ = useQuery({
    queryKey: ['companies', client?.id, 'templates'],
    enabled: Boolean(client?.id),
    queryFn: async ({ signal }) => {
      const res = await apiRequest<CompanyTemplateMappingRow[] | Record<string, string>>(
        `/api/companies/${client?.id}/templates`,
        { signal }
      );
      return res.data ?? [];
    },
  });

  useEffect(() => {
    const raw = existingQ.data;
    if (!raw) return;
    const next: Record<string, string> = {};
    if (Array.isArray(raw)) {
      for (const row of raw) {
        const op = String(row.operationType ?? '').trim().toUpperCase();
        const code = String(row.templateCode ?? '').trim();
        if (op) next[op] = code;
      }
      for (const grp of TEMPLATE_GROUPS) {
        if (!next[`${grp.key}_PDF`] && next[grp.key]) {
          next[`${grp.key}_PDF`] = next[grp.key] ?? '';
        }
      }
    } else if (typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw)) {
        if (/^\d+$/.test(k)) continue;
        next[k.toUpperCase()] = String(v ?? '');
      }
    }
    setMappings(next);
  }, [existingQ.data]);

  const saveMut = useMutation({
    mutationFn: async () => {
      const payload: Record<string, string> = {};
      for (const grp of TEMPLATE_GROUPS) {
        const pdfKey = `${grp.key}_PDF`;
        const xlsKey = `${grp.key}_EXCEL`;
        payload[pdfKey] = mappings[pdfKey] ?? '';
        payload[xlsKey] = mappings[xlsKey] ?? '';
        if (mappings[pdfKey]) payload[grp.key] = mappings[pdfKey] ?? '';
      }
      return apiRequest(`/api/companies/${client?.id}/templates`, {
        method: 'POST',
        body: payload,
      });
    },
    onSuccess: () => {
      pushToast({ tone: 'success', title: 'Document Templates Linked' });
      onClose();
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  if (!client) return null;
  const catalog = catalogQ.data ?? [];
  const pdfCount = catalog.filter((c) => !String(c.format ?? '').toUpperCase().includes('EXCEL')).length;
  const xlsCount = catalog.filter((c) => String(c.format ?? '').toUpperCase().includes('EXCEL')).length;

  return (
    <ModalFrame
      open
      size="xl"
      title={`Link Document Templates: ${client.company_name ?? ''}`}
      subtitle="Multi-tenant template binding — PDF & Excel layouts isolated per company"
      icon="layers"
      onClose={onClose}
    >
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <div className="erp-settings-subcard"><div className="erp-fg-neutral">PDF Rendering Engine</div><div className="font-bold text-sm erp-fg-primary">{pdfCount} templates</div></div>
          <div className="erp-settings-subcard"><div className="erp-fg-neutral">Excel Studio Templates</div><div className="font-bold text-sm erp-fg-success">{xlsCount} templates</div></div>
          <div className="erp-settings-subcard"><div className="erp-fg-neutral">Master Tenant Isolation</div><div className="font-bold text-sm erp-fg-purple">100% Sealed</div></div>
          <div className="erp-settings-subcard"><div className="erp-fg-neutral">Operations Covered</div><div className="font-bold text-sm erp-fg-indigo">4 of 4 Active</div></div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {TEMPLATE_GROUPS.map((grp) => {
            const pdfKey = `${grp.key}_PDF`;
            const xlsKey = `${grp.key}_EXCEL`;
            const groupOpts = catalog.filter((c) => {
              const opType = String(c.operationType ?? c.operation ?? '').toUpperCase();
              return !opType || opType === grp.key || opType === pdfKey || opType === xlsKey;
            });
            const pdfOpts = groupOpts.filter((c) => !String(c.format ?? '').toUpperCase().includes('EXCEL'));
            const xlsOpts = groupOpts.filter((c) => String(c.format ?? '').toUpperCase().includes('EXCEL'));
            return (
              <div key={grp.key} className="erp-settings-subcard space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold">{grp.label}</span>
                  <StatusBadge status={grp.badge} tone="indigo" />
                </div>
                <FormField label="PDF Template" htmlFor={`tpl-${pdfKey}`}>
                  <ErpSelect
                    id={`tpl-${pdfKey}`}
                    value={mappings[pdfKey] ?? ''}
                    onChange={(e) => setMappings((p) => ({ ...p, [pdfKey]: e.target.value }))}
                  >
                    <option value="">Default System Template</option>
                    {pdfOpts.map((o) => {
                      const val = o.code || String(o.id ?? o.name);
                      return <option key={val} value={val}>{o.name || val}</option>;
                    })}
                  </ErpSelect>
                </FormField>
                <FormField label="Excel Template" htmlFor={`tpl-${xlsKey}`}>
                  <ErpSelect
                    id={`tpl-${xlsKey}`}
                    value={mappings[xlsKey] ?? ''}
                    onChange={(e) => setMappings((p) => ({ ...p, [xlsKey]: e.target.value }))}
                  >
                    <option value="">Default System Template</option>
                    {xlsOpts.map((o) => {
                      const val = o.code || String(o.id ?? o.name);
                      return <option key={val} value={val}>{o.name || val}</option>;
                    })}
                  </ErpSelect>
                </FormField>
              </div>
            );
          })}
        </div>
        <div className="erp-settings-impact">
          Changes apply strictly to <strong>{client.company_name ?? 'this tenant'}</strong> and never affect other companies&apos; document branding or layouts.
        </div>
        <div className="flex flex-wrap justify-between gap-2">
          <ErpButton size="sm" roleVariant="secondary" icon="refresh" onClick={() => setMappings({ ...JASVI_DEFAULTS })}>
            Reset to Jasvi Defaults
          </ErpButton>
          <div className="flex gap-2">
            <ErpButton size="sm" roleVariant="ghost" onClick={onClose}>Cancel</ErpButton>
            <ErpButton size="sm" roleVariant="save" icon="save" disabled={saveMut.isPending} onClick={() => saveMut.mutate()}>
              Save Template Mapping
            </ErpButton>
          </div>
        </div>
      </div>
    </ModalFrame>
  );
}
