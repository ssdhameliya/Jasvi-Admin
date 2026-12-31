import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpInput,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { useAuth } from '../../../core/auth/permissions';

interface ModuleRule {
  moduleKey: string;
  label: string;
  group: string;
  enabled: boolean;
  minAmount: number;
  scope: string;
  infoText: string;
  requiredPermission: string;
}

interface LoaderSubRule {
  subKey: string;
  label: string;
  enabled: boolean;
  infoText: string;
}

interface NotifySettings {
  inAppEnabled: boolean;
  emailEnabled: boolean;
  whatsappEnabled: boolean;
  slaHours: number;
}

interface FullPolicy {
  masterEnabled: boolean;
  applyToAdmin: boolean;
  applyToSuperAdmin: boolean;
  blockSelfApproval: boolean;
  modules: ModuleRule[];
  loaderSubModules: LoaderSubRule[];
  notifications: NotifySettings;
}

interface FullPolicyResponse {
  policy: FullPolicy;
  checkerCountsByModule?: Record<string, number>;
  totalEligibleCheckers?: number;
  warnings?: string[];
}

export function MakerCheckerPanel() {
  const { pushToast } = useToast();
  const { isAdmin, isSuperAdmin } = useAuth();
  const canEdit = isAdmin || isSuperAdmin;
  const qc = useQueryClient();
  const [form, setForm] = useState<FullPolicy | null>(null);

  const policyQuery = useQuery({
    queryKey: ['maker-checker', 'policy', 'full'],
    queryFn: async ({ signal }) => {
      const res = await apiRequest<FullPolicyResponse>('/api/maker-checker/policy/full', { signal });
      return res.data;
    },
  });

  useEffect(() => {
    if (policyQuery.data?.policy) {
      setForm(policyQuery.data.policy);
    }
  }, [policyQuery.data]);

  const saveMut = useMutation({
    mutationFn: async (payload: FullPolicy) =>
      apiRequest<FullPolicyResponse>('/api/maker-checker/policy/full', { method: 'PUT', body: payload }),
    onSuccess: (res) => {
      if (res.data?.policy) setForm(res.data.policy);
      void qc.invalidateQueries({ queryKey: ['maker-checker', 'policy', 'full'] });
      void qc.invalidateQueries({ queryKey: ['support', 'settings'] });
      pushToast({
        tone: 'success',
        title: 'Maker / Checker Policies Saved',
        body: 'All 16 module & 9 Data Loader policies updated on server.',
      });
    },
    onError: (err) => pushToast({ tone: 'danger', title: 'Save Failed', body: err instanceof Error ? err.message : 'Error' }),
  });

  if (policyQuery.isLoading) {
    return <p className="text-sm erp-fg-neutral m-0">Loading full Maker / Checker Policy Matrix...</p>;
  }
  if (policyQuery.error || !form) {
    return (
      <div className="erp-settings-section erp-tone-danger text-sm font-semibold">
        Could not load Maker/Checker Policy Matrix: {policyQuery.error instanceof Error ? policyQuery.error.message : 'Empty response'}
      </div>
    );
  }

  const totalCheckers = policyQuery.data?.totalEligibleCheckers ?? 0;
  const countsByMod = policyQuery.data?.checkerCountsByModule ?? {};
  const warnings = policyQuery.data?.warnings ?? [];

  const grouped = new Map<string, ModuleRule[]>();
  for (const rule of form.modules ?? []) {
    const grp = rule.group || 'Other';
    const existing = grouped.get(grp) ?? [];
    existing.push(rule);
    grouped.set(grp, existing);
  }

  const updateModule = (moduleKey: string, patch: Partial<ModuleRule>) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            modules: prev.modules.map((m) => (m.moduleKey === moduleKey ? { ...m, ...patch } : m)),
          }
        : prev
    );
  };

  const setGroupEnabled = (groupName: string, enabled: boolean) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            modules: prev.modules.map((m) => ((m.group || 'Other') === groupName ? { ...m, enabled } : m)),
          }
        : prev
    );
  };

  const updateLoader = (subKey: string, enabled: boolean) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            loaderSubModules: prev.loaderSubModules.map((s) => (s.subKey === subKey ? { ...s, enabled } : s)),
          }
        : prev
    );
  };

  const setAllLoader = (enabled: boolean) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            loaderSubModules: prev.loaderSubModules.map((s) => ({ ...s, enabled })),
          }
        : prev
    );
  };

  const notify = form.notifications ?? { inAppEnabled: true, emailEnabled: false, whatsappEnabled: false, slaHours: 24 };

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 font-bold text-sm">
              <ErpIcon name="makerChecker" size={16} tone="warning" />
              <span>Universal Maker / Checker Policy Matrix</span>
            </div>
            <p className="erp-field-hint m-0">
              Toggle all 16 ERP modules and 9 Data Loader sub-types independently, with Min ₹ thresholds, scopes, and live Checker counts.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge
              status={`${totalCheckers} ACTIVE CHECKER${totalCheckers === 1 ? '' : 'S'}`}
              tone={totalCheckers < 2 ? 'warning' : 'success'}
            />
            <ErpButton roleVariant="save" size="sm" icon="save" disabled={!canEdit || saveMut.isPending} onClick={() => saveMut.mutate(form)}>
              Save All Policies
            </ErpButton>
          </div>
        </div>

        <div className="erp-settings-subcard flex flex-wrap items-center justify-between gap-4">
          <ErpToggleSwitch
            checked={form.masterEnabled}
            disabled={!canEdit}
            onChange={(v) => setForm((p) => (p ? { ...p, masterEnabled: v } : p))}
            label="Master Maker / Checker Engine"
            description="Turning OFF disables Maker/Checker immediately across all modules."
            tone="primary"
          />
          <div className="flex flex-wrap gap-4">
            <ErpToggleSwitch
              checked={form.blockSelfApproval}
              disabled={!canEdit}
              onChange={(v) => setForm((p) => (p ? { ...p, blockSelfApproval: v } : p))}
              label="Four-Eyes Lock (Block Self-Approval)"
              tone="warning"
            />
            <ErpToggleSwitch
              checked={form.applyToAdmin}
              disabled={!canEdit}
              onChange={(v) => setForm((p) => (p ? { ...p, applyToAdmin: v } : p))}
              label="Apply to Admin entries"
              tone="info"
            />
            <ErpToggleSwitch
              checked={form.applyToSuperAdmin}
              disabled={!canEdit}
              onChange={(v) => setForm((p) => (p ? { ...p, applyToSuperAdmin: v } : p))}
              label="Apply to Super Admin entries"
              tone="danger"
            />
          </div>
        </div>

        {warnings.length > 0 ? (
          <div className="space-y-1">
            {warnings.map((w, i) => (
              <div key={i} className="erp-settings-impact erp-tone-warning flex items-center gap-2">
                <ErpIcon name="warning" size={14} tone="warning" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {Array.from(grouped.entries()).map(([groupName, rules]) => (
        <div key={groupName} className="erp-settings-section space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-sm">{groupName}</div>
            <div className="flex gap-1.5">
              <ErpButton roleVariant="secondary" size="sm" onClick={() => setGroupEnabled(groupName, true)}>All ON</ErpButton>
              <ErpButton roleVariant="ghost" size="sm" onClick={() => setGroupEnabled(groupName, false)}>All OFF</ErpButton>
            </div>
          </div>
          <div className="space-y-2">
            {rules.map((m) => {
              const cCount = countsByMod[m.moduleKey] ?? 0;
              const scopes =
                m.moduleKey.toUpperCase() === 'DATA_LOADER'
                  ? ['ALL']
                  : m.moduleKey.toUpperCase() === 'BANK_MATCH'
                    ? ['ALL', 'MATCH_ONLY', 'CREATE_ONLY', 'EDIT_CANCEL']
                    : ['ALL', 'CREATE_ONLY', 'EDIT_CANCEL'];
              return (
                <div key={m.moduleKey} className="erp-settings-subcard flex flex-wrap items-center gap-3 justify-between">
                  <div className="min-w-56 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold">{m.label}</span>
                      <StatusBadge
                        status={`${cCount} checker${cCount === 1 ? '' : 's'}`}
                        tone={cCount < 1 ? 'danger' : cCount === 1 ? 'warning' : 'info'}
                      />
                    </div>
                    <div className="erp-field-hint">{m.infoText}</div>
                    <div className="erp-field-hint erp-mono">Permission: {m.requiredPermission}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="w-28">
                      <ErpInput
                        type="number"
                        min={0}
                        step="1"
                        value={String(m.minAmount ?? 0)}
                        placeholder="Min ₹"
                        aria-label={`${m.label} minimum amount`}
                        onChange={(e) => updateModule(m.moduleKey, { minAmount: Math.max(0, Number(e.target.value) || 0) })}
                      />
                    </div>
                    <div className="w-36">
                      <ErpSelect
                        value={m.scope || 'ALL'}
                        aria-label={`${m.label} scope`}
                        onChange={(e) => updateModule(m.moduleKey, { scope: e.target.value })}
                      >
                        {scopes.map((s) => <option key={s} value={s}>{s}</option>)}
                      </ErpSelect>
                    </div>
                    <ErpToggleSwitch
                      checked={m.enabled}
                      disabled={!canEdit}
                      onChange={(enabled) => updateModule(m.moduleKey, { enabled })}
                      label={m.enabled ? 'ON' : 'OFF'}
                      tone="success"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <div className="erp-settings-section space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-bold text-sm">Data Loader Sub-Module Switches (Requires Data Loader Master ON)</div>
          <div className="flex gap-1.5">
            <ErpButton roleVariant="secondary" size="sm" onClick={() => setAllLoader(true)}>All Loader ON</ErpButton>
            <ErpButton roleVariant="ghost" size="sm" onClick={() => setAllLoader(false)}>All Loader OFF</ErpButton>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
          {(form.loaderSubModules ?? []).map((sub) => (
            <div key={sub.subKey} className="erp-settings-subcard flex items-center justify-between gap-2">
              <ErpToggleSwitch
                checked={sub.enabled}
                onChange={(enabled) => updateLoader(sub.subKey, enabled)}
                label={sub.label}
                description={sub.infoText}
                tone="info"
              />
            </div>
          ))}
        </div>
      </div>

      <div className="erp-settings-section space-y-3">
        <div className="font-bold text-sm">Notifications &amp; Pending Approval SLA</div>
        <div className="flex flex-wrap items-end gap-5">
          <ErpToggleSwitch
            checked={notify.inAppEnabled}
            onChange={(v) => setForm((p) => (p ? { ...p, notifications: { ...notify, inAppEnabled: v } } : p))}
            label="In-App Targeted Bell Alerts"
            tone="primary"
          />
          <ErpToggleSwitch
            checked={notify.emailEnabled}
            onChange={(v) => setForm((p) => (p ? { ...p, notifications: { ...notify, emailEnabled: v } } : p))}
            label="Async Email Alerts to Checkers/Makers"
            tone="purple"
          />
          <ErpToggleSwitch
            checked={notify.whatsappEnabled}
            onChange={(v) => setForm((p) => (p ? { ...p, notifications: { ...notify, whatsappEnabled: v } } : p))}
            label="Async WhatsApp Alerts to Checkers/Makers"
            tone="success"
          />
          <div className="w-36">
            <FormField label="SLA Reminder (hrs)" icon="clock" htmlFor="mc-sla">
              <ErpInput
                id="mc-sla"
                type="number"
                min={1}
                max={720}
                value={String(notify.slaHours ?? 24)}
                onChange={(e) =>
                  setForm((p) =>
                    p ? { ...p, notifications: { ...notify, slaHours: Math.max(1, Math.min(720, Number(e.target.value) || 24)) } } : p
                  )
                }
              />
            </FormField>
          </div>
        </div>
      </div>
    </div>
  );
}
