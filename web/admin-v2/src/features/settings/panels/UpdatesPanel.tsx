import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
} from '../../../components/erp/ErpControls';
import { ModalFrame } from '../../../components/erp/dialogs/ErpModals';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import type { LicenseStatusDto } from '../../../core/auth/authApi';
import { useAuth } from '../../../core/auth/permissions';
import { LicenseActivationModal } from '../../auth/AuthDialogs';
import { getVal, isBool, type SettingsPanelProps } from './types';

interface ReleaseMeta {
  version?: string;
  tagName?: string;
  publishedAt?: string;
  notes?: string;
  body?: string;
}

export function UpdatesPanel({ values, draft, setField, saveImmediate }: SettingsPanelProps) {
  const { pushToast } = useToast();
  const { isAdmin, hasPermission } = useAuth();
  const canCheck = isAdmin || hasPermission('APPLICATION_UPDATES.CHECK');
  const qc = useQueryClient();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [activateOpen, setActivateOpen] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['runtime', 'health'],
    queryFn: async ({ signal }) =>
      (await apiRequest<{ version?: string; build?: string; status?: string; environment?: string }>('/api/runtime/health', { signal })).data ?? {},
  });

  const licenseQuery = useQuery({
    queryKey: ['license', 'status'],
    enabled: licenseOpen || activateOpen,
    queryFn: async ({ signal }) =>
      (await apiRequest<LicenseStatusDto>('/api/license/status', { signal })).data ?? null,
  });

  const latestQuery = useQuery({
    queryKey: ['updates', 'latest'],
    queryFn: async ({ signal }) => (await apiRequest<ReleaseMeta>('/api/updates/releases/latest', { signal })).data ?? {},
  });

  const historyQuery = useQuery({
    queryKey: ['updates', 'releases'],
    enabled: historyOpen,
    queryFn: async ({ signal }) => (await apiRequest<ReleaseMeta[]>('/api/updates/releases', { signal })).data ?? [],
  });

  const currentVersion = healthQuery.data?.version || '12.0.24';
  const latestVersion = latestQuery.data?.version || latestQuery.data?.tagName || 'Not checked yet';

  return (
    <div className="space-y-4">
      <div className="erp-settings-section space-y-3">
        <div>
          <div className="flex items-center gap-2 font-bold text-sm">
            <ErpIcon name="refresh" size={16} tone="indigo" />
            <span>Application Updates</span>
          </div>
          <p className="erp-field-hint m-0">Check the company update service, prepare verified installers and protect the database before updating.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Current Version</div>
            <div className="text-lg font-bold erp-mono">{currentVersion}</div>
            <div className="erp-field-hint">Env: {healthQuery.data?.environment || 'LIVE'}</div>
          </div>
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Latest Available</div>
            <div className="text-lg font-bold erp-mono">{latestVersion}</div>
            <div className="erp-field-hint">{latestQuery.isFetching ? 'Checking...' : latestQuery.error ? 'Unavailable' : 'Checked'}</div>
          </div>
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Last Checked</div>
            <div className="text-sm font-bold">{getVal(values, draft, 'update.lastChecked', 'Never')}</div>
            <div className="erp-field-hint">Automatic checks run at most twice daily</div>
          </div>
        </div>

        <div className="erp-settings-subcard grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Update Channel" icon="layers" htmlFor="upd-chan">
            <ErpSelect id="upd-chan" value={getVal(values, draft, 'update.channel', 'STABLE')} onChange={(e) => setField('update.channel', e.target.value)}>
              <option value="STABLE">STABLE</option>
              <option value="BETA">BETA</option>
            </ErpSelect>
          </FormField>
          <div className="self-end text-xs erp-field-hint">
            Windows EXE/MSI or macOS DMG/PKG is selected automatically on desktop workstations.
          </div>
        </div>

        <div className="erp-settings-subcard flex flex-wrap gap-6">
          <ErpToggleSwitch
            checked={isBool(getVal(values, draft, 'update.checkAtStartup', 'true'), true)}
            onChange={(v) => setField('update.checkAtStartup', String(v))}
            label="Check automatically at startup"
            tone="primary"
          />
          <ErpToggleSwitch
            checked={isBool(getVal(values, draft, 'update.downloadInBackground', 'false'), false)}
            onChange={(v) => setField('update.downloadInBackground', String(v))}
            label="Allow background downloads after approval"
            tone="teal"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <ErpButton
            roleVariant="primary"
            size="sm"
            icon="refresh"
            disabled={!canCheck}
            onClick={() => {
              void qc.invalidateQueries({ queryKey: ['updates', 'latest'] });
              saveImmediate('update.lastChecked', new Date().toISOString());
              pushToast({ tone: 'info', title: 'Checking for updates...' });
            }}
          >
            Check for Updates
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setWhatsNewOpen(true)}>
            What’s New
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="audit" onClick={() => setHistoryOpen(true)}>
            View Update History
          </ErpButton>
          <ErpButton
            roleVariant="secondary"
            size="sm"
            icon="activity"
            onClick={() => {
              void qc.invalidateQueries({ queryKey: ['runtime', 'health'] });
              pushToast({ tone: 'success', title: 'System Health', body: `Status: ${healthQuery.data?.status ?? 'UP'} • Version: ${currentVersion}` });
            }}
          >
            System Health
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="key" onClick={() => setLicenseOpen(true)}>
            Subscription &amp; Licensing
          </ErpButton>
        </div>
      </div>

      <ModalFrame open={whatsNewOpen} title={`What’s New (${latestVersion})`} icon="view" size="md" onClose={() => setWhatsNewOpen(false)}>
        <div className="text-sm whitespace-pre-wrap">
          {latestQuery.data?.notes || latestQuery.data?.body || 'No release notes published for this version.'}
        </div>
      </ModalFrame>

      <ModalFrame open={historyOpen} title="Update History" icon="audit" size="md" onClose={() => setHistoryOpen(false)}>
        <div className="space-y-2">
          {historyQuery.isLoading ? (
            <div className="erp-field-hint">Loading release history...</div>
          ) : (historyQuery.data ?? []).length === 0 ? (
            <div className="erp-field-hint">No release history returned.</div>
          ) : (
            (historyQuery.data ?? []).slice(0, 20).map((rel, i) => (
              <div key={String(rel.version ?? rel.tagName ?? i)} className="erp-settings-subcard flex items-center justify-between gap-2 text-xs">
                <div className="font-bold erp-mono">{rel.version || rel.tagName}</div>
                <div className="erp-field-hint">{rel.publishedAt || ''}</div>
              </div>
            ))
          )}
        </div>
      </ModalFrame>

      <ModalFrame open={licenseOpen} title="Subscription & Licensing" icon="key" size="md" onClose={() => setLicenseOpen(false)}>
        <div className="space-y-3 text-xs">
          {licenseQuery.isLoading ? (
            <div className="erp-field-hint">Fetching live license status from /api/license/status...</div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="erp-settings-subcard">
                <div className="erp-field-hint">License Status</div>
                <div className="text-sm font-bold erp-mono">{licenseQuery.data?.status ?? 'UNKNOWN'}</div>
              </div>
              <div className="erp-settings-subcard">
                <div className="erp-field-hint">Plan / Tier</div>
                <div className="text-sm font-bold erp-mono">{licenseQuery.data?.tier ?? '—'}</div>
              </div>
              <div className="erp-settings-subcard">
                <div className="erp-field-hint">Company</div>
                <div className="text-sm font-bold">{licenseQuery.data?.companyName ?? '—'}{licenseQuery.data?.companyCode ? ` (${licenseQuery.data.companyCode})` : ''}</div>
              </div>
              <div className="erp-settings-subcard">
                <div className="erp-field-hint">Licensed Users</div>
                <div className="text-sm font-bold erp-mono">{licenseQuery.data?.maxUsers ?? '—'}</div>
              </div>
              <div className="erp-settings-subcard">
                <div className="erp-field-hint">Valid Until</div>
                <div className="text-sm font-bold erp-mono">{licenseQuery.data?.validUntil ?? '—'}</div>
              </div>
              <div className="erp-settings-subcard">
                <div className="erp-field-hint">Days Remaining</div>
                <div className="text-sm font-bold erp-mono">{licenseQuery.data?.daysRemaining ?? '—'}</div>
              </div>
              <div className="erp-settings-subcard">
                <div className="erp-field-hint">Write Access</div>
                <div className="text-sm font-bold erp-mono">{licenseQuery.data?.isWriteAllowed === false ? 'READ-ONLY' : 'ENABLED'}</div>
              </div>
              <div className="erp-settings-subcard">
                <div className="erp-field-hint">Machine ID</div>
                <div className="text-xs font-bold erp-mono break-all">{licenseQuery.data?.currentMachineId ?? licenseQuery.data?.machineId ?? '—'}</div>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="erp-field-hint">Server v{currentVersion} • Env: {healthQuery.data?.environment || 'LIVE'}</span>
            <div className="flex gap-2">
              <ErpButton roleVariant="secondary" size="sm" icon="refresh" onClick={() => void qc.invalidateQueries({ queryKey: ['license', 'status'] })}>
                Refresh
              </ErpButton>
              <ErpButton roleVariant="primary" size="sm" icon="key" onClick={() => { setLicenseOpen(false); setActivateOpen(true); }}>
                Activate / Renew License
              </ErpButton>
            </div>
          </div>
        </div>
      </ModalFrame>

      <LicenseActivationModal
        open={activateOpen}
        license={licenseQuery.data ?? null}
        onRefreshed={() => void qc.invalidateQueries({ queryKey: ['license', 'status'] })}
        onClose={() => setActivateOpen(false)}
      />
    </div>
  );
}
