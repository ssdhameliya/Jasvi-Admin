import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { apiRequest } from '../api/httpClient';
import { saveCachedBrandSnapshotFromSettings } from '../auth/authBranding';
import { configurePdfBranding } from '../export/exportRegister';
import { configureBusinessClock, type ClockConfig } from '../clock/businessClock';

export const CORE_MODULE_FLAGS = [
  'module.gl.enabled',
  'module.gl.autoPost',
  'module.gl.trialBalance',
  'module.gst.enabled',
  'module.gst.auto2bMatch',
  'module.gst.posGating',
  'module.tds.enabled',
  'module.automation.threeWayMatch',
  'module.automation.autoDraftDebitNote',
  'module.automation.stockAutoReorder',
  'module.automation.creditHardStop',
  'module.briefing.daily',
  'module.briefing.whatsapp',
  'module.briefing.email',
  'module.inventory.batchSerialTracking',
  'module.collections.enabled',
  'module.collections.whatsapp',
  'module.collections.email',
  'module.collections.attachStatementPdf',
  'module.bankRules.enabled',
  'module.bankRules.suggestOnImport',
  'module.bankRules.autoApplyOnImport',
  'module.bankRules.promptSaveOnAction',
  'module.einvoice.liveApi',
  'module.eway.automation',
  'inventory.line_godown.enabled',
  'inventory.sale.godown_transfer_prompt',
] as const;

export const MAKER_CHECKER_FLAGS = [
  'maker_checker.enabled',
  'maker_checker.block_self_approval',
  'maker_checker.apply_to_admin',
  'maker_checker.apply_to_super_admin',
  'maker_checker.sale.enabled',
  'maker_checker.purchase.enabled',
  'maker_checker.payment.enabled',
  'maker_checker.bank_match.enabled',
  'maker_checker.return.enabled',
  'maker_checker.credit_debit_note.enabled',
  'maker_checker.quotation.enabled',
  'maker_checker.finance_voucher.enabled',
  'maker_checker.journal.enabled',
  'maker_checker.gst_statutory.enabled',
  'maker_checker.item_master.enabled',
  'maker_checker.party_master.enabled',
  'maker_checker.master_data.enabled',
  'maker_checker.stock_adjustment.enabled',
  'maker_checker.document_delete_cancel.enabled',
  'maker_checker.data_loader.enabled',
] as const;

export interface SettingsState {
  values: Record<string, string>;
  hydrated: boolean;
  companyName: string;
  environment: 'LOCAL' | 'UAT' | 'PROD';
}

interface SettingsContextValue {
  state: SettingsState;
  isFlagEnabled: (key: string, defaultValue?: boolean) => boolean;
  getSetting: (key: string, fallback?: string) => string;
  hydrateFromServer: () => Promise<void>;
  applySnapshot: (values: Record<string, string>, meta?: Partial<Pick<SettingsState, 'companyName' | 'environment'>>) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

function normalizeDatePattern(raw: string | undefined): ClockConfig['datePattern'] | undefined {
  if (!raw) return undefined;
  const up = raw.trim().toUpperCase();
  if (up === 'DD-MM-YYYY' || up === 'DD/MM/YYYY' || up === 'YYYY-MM-DD' || up === 'MM/DD/YYYY' || up === 'DD MMM YYYY') return up;
  if (up.includes('DD MMM')) return 'DD MMM YYYY';
  return undefined;
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SettingsState>({
    values: {},
    hydrated: false,
    companyName: 'Jasvi Industries',
    environment: 'UAT',
  });

  const applySnapshot = useCallback(
    (values: Record<string, string>, meta?: Partial<Pick<SettingsState, 'companyName' | 'environment'>>) => {
      const pattern = normalizeDatePattern(
        values['date.format'] ?? values['company.dateFormat'] ?? values['ui.date.pattern']
      );
      const tz = values['timezone.business'] ?? values['company.timeZone'] ?? values['company.timezone'];
      const rawTimeFmt = (values['company.timeFormat'] ?? values['time.format'] ?? '').toLowerCase();
      const time24h = rawTimeFmt ? !rawTimeFmt.includes('a') && rawTimeFmt.includes('HH') : undefined;
      configureBusinessClock({
        ...(tz ? { timezone: tz } : {}),
        ...(pattern ? { datePattern: pattern } : {}),
        ...(time24h !== undefined ? { time24h } : {}),
      });
      saveCachedBrandSnapshotFromSettings(values);
      setState((prev) => {
        const merged = { ...prev.values, ...values };
        configurePdfBranding(merged);
        return {
          values: merged,
          hydrated: true,
          companyName: meta?.companyName ?? values['company.name'] ?? prev.companyName,
          environment: meta?.environment ?? prev.environment,
        };
      });
    },
    []
  );

  const hydrateFromServer = useCallback(async () => {
    const [settingsRes, healthRes] = await Promise.allSettled([
      apiRequest<Record<string, string>>('/api/support/settings'),
      apiRequest<{ businessZone?: string; dateFormat?: string; timeFormat?: string; environment?: string }>('/api/runtime/health'),
    ]);
    const merged: Record<string, string> = {};
    let env: SettingsState['environment'] | undefined;
    if (healthRes.status === 'fulfilled' && healthRes.value.data) {
      const h = healthRes.value.data;
      if (h.businessZone) merged['timezone.business'] = h.businessZone;
      if (h.dateFormat) merged['date.format'] = h.dateFormat;
      if (h.timeFormat) merged['company.timeFormat'] = h.timeFormat;
      if (h.environment === 'PROD' || h.environment === 'UAT' || h.environment === 'LOCAL') env = h.environment;
    }
    if (settingsRes.status === 'fulfilled' && settingsRes.value.data && typeof settingsRes.value.data === 'object') {
      Object.assign(merged, settingsRes.value.data);
    }
    applySnapshot(merged, env ? { environment: env } : undefined);
  }, [applySnapshot]);

  const isFlagEnabled = useCallback(
    (key: string, defaultValue = true) => {
      const raw = state.values[key];
      if (raw === undefined) return defaultValue;
      return raw.toLowerCase() === 'true' || raw === '1';
    },
    [state.values]
  );

  const getSetting = useCallback(
    (key: string, fallback = '') => state.values[key] ?? fallback,
    [state.values]
  );

  const value = useMemo(
    () => ({ state, isFlagEnabled, getSetting, hydrateFromServer, applySnapshot }),
    [state, isFlagEnabled, getSetting, hydrateFromServer, applySnapshot]
  );

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings must be used within SettingsProvider');
  return ctx;
}
