import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ErpButton,
  ErpIcon,
  ErpSelect,
  ErpToggleSwitch,
  FormField,
  StatusBadge,
} from '../../../components/erp/ErpControls';
import { useToast } from '../../../components/erp/ToastProvider';
import { apiRequest } from '../../../core/api/httpClient';
import { getVal, isBool, type SettingsPanelProps } from './types';

interface ReleaseMeta {
  version?: string;
  tagName?: string;
  publishedAt?: string;
  notes?: string;
  body?: string;
}

export function UpdatesPanel({ values, draft, setField }: SettingsPanelProps) {
  const { pushToast } = useToast();
  const qc = useQueryClient();
  const [showHistory, setShowHistory] = useState(false);

  const healthQuery = useQuery({
    queryKey: ['runtime', 'health'],
    queryFn: async ({ signal }) =>
      (await apiRequest<{ version?: string; build?: string; status?: string; environment?: string }>('/api/runtime/health', { signal })).data ?? {},
  });

  const latestQuery = useQuery({
    queryKey: ['updates', 'latest'],
    queryFn: async ({ signal }) => (await apiRequest<ReleaseMeta>('/api/updates/releases/latest', { signal })).data ?? {},
  });

  const historyQuery = useQuery({
    queryKey: ['updates', 'releases'],
    enabled: showHistory,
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
          <p className="erp-field-hint m-0">Check the company update service, review release history, and inspect server health.</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Current Server Version</div>
            <div className="text-lg font-bold erp-mono">{currentVersion}</div>
            <div className="erp-field-hint">Env: {healthQuery.data?.environment || 'LIVE'}</div>
          </div>
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Latest Available</div>
            <div className="text-lg font-bold erp-mono">{latestVersion}</div>
            <div className="erp-field-hint">{latestQuery.isFetching ? 'Checking...' : latestQuery.error ? 'Unavailable' : 'Synced'}</div>
          </div>
          <div className="erp-settings-subcard">
            <div className="erp-field-hint">Last Checked</div>
            <div className="text-sm font-bold">{getVal(values, draft, 'update.lastChecked', 'Live')}</div>
            <div className="erp-field-hint">Web Portal auto-updates on deploy</div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <FormField label="Update Channel" icon="layers" htmlFor="upd-chan">
            <ErpSelect id="upd-chan" value={getVal(values, draft, 'update.channel', 'STABLE')} onChange={(e) => setField('update.channel', e.target.value)}>
              <option value="STABLE">STABLE (Production Releases)</option>
              <option value="UAT">UAT (Pre-Release Testing)</option>
            </ErpSelect>
          </FormField>
          <div className="erp-settings-subcard self-end text-xs erp-field-hint">
            Desktop installer packages (EXE/MSI/DMG) are served from the private GitHub update gateway via this server.
          </div>
        </div>

        <div className="flex flex-wrap gap-6">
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
            onClick={() => {
              void qc.invalidateQueries({ queryKey: ['updates', 'latest'] });
              pushToast({ tone: 'info', title: 'Checking for updates...' });
            }}
          >
            Check for Updates
          </ErpButton>
          <ErpButton roleVariant="secondary" size="sm" icon="view" onClick={() => setShowHistory((p) => !p)}>
            {showHistory ? 'Hide Update History' : 'View Update History'}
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
        </div>

        {latestQuery.data?.notes || latestQuery.data?.body ? (
          <div className="erp-settings-subcard space-y-1">
            <div className="font-bold text-xs">What&apos;s New ({latestVersion})</div>
            <div className="erp-field-hint whitespace-pre-wrap">{latestQuery.data.notes || latestQuery.data.body}</div>
          </div>
        ) : null}

        {showHistory ? (
          <div className="erp-settings-subcard space-y-2">
            <div className="font-bold text-xs">Release History</div>
            {(historyQuery.data ?? []).length === 0 ? (
              <div className="erp-field-hint">No release history returned.</div>
            ) : (
              (historyQuery.data ?? []).slice(0, 12).map((rel, i) => (
                <div key={String(rel.version ?? rel.tagName ?? i)} className="erp-card p-2.5 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-bold erp-mono">{rel.version || rel.tagName}</div>
                    <div className="erp-field-hint">{rel.publishedAt || ''}</div>
                  </div>
                  <StatusBadge status="PUBLISHED" tone="success" />
                </div>
              ))
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
