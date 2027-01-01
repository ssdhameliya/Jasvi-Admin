import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export type DeepLinkView =
  | 'dashboard'
  | 'sales'
  | 'sale-editor'
  | 'quotations'
  | 'enquiries'
  | 'sales-returns'
  | 'credit-notes'
  | 'customers'
  | 'purchases'
  | 'purchase-editor'
  | 'purchase-returns'
  | 'debit-notes'
  | 'suppliers'
  | 'items'
  | 'inventory'
  | 'barcode'
  | 'import'
  | 'finance'
  | 'general-ledger'
  | 'financial-statements'
  | 'aging-analysis'
  | 'settlements'
  | 'banking'
  | 'bank-entry'
  | 'expense-entry'
  | 'bank-statement'
  | 'bank-brs'
  | 'purchase-recon'
  | 'recon-supplier'
  | 'compliance'
  | 'gst-compliance'
  | 'eway-bill'
  | 'tally-batches'
  | 'clients-directory'
  | 'client-templates'
  | 'collab'
  | 'maker-checker'
  | 'governance'
  | 'audit-trail'
  | 'automation'
  | 'backup-restore'
  | 'diagnostics'
  | 'downloads'
  | 'reports'
  | 'document-studio'
  | 'excel-studio'
  | 'reminders'
  | 'communications'
  | 'superadmin'
  | 'remote-access'
  | 'server-telemetry'
  | 'settings'
  | 'masters'
  | 'access'
  | 'profile'
  | 'ui-kit';

export interface DeepLinkTarget {
  view: DeepLinkView;
  moduleKey: string;
  reference: string;
  recordId?: number | string | null;
  action?: 'VIEW' | 'EDIT' | 'APPROVE' | 'PAYMENT';
  source: string;
  nonce: number;
}

/**
 * 1:1 Web port of Jasvi-Desktop DeepLinkRouter.java.
 * Resolves moduleKey / targetFxml / reference prefix (PRF, JV, IN/, QT/, SR/, CN/, ENQ/, etc.)
 * into the exact target screen + filter reference.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function resolveDeepLinkTarget(input: {
  moduleKey?: string;
  targetFxml?: string;
  reference?: string;
  recordId?: number | string | null;
  action?: 'VIEW' | 'EDIT' | 'APPROVE' | 'PAYMENT';
  source?: string;
}): DeepLinkTarget | null {
  const ref = (input.reference ?? '').trim();
  const rawMod = (input.moduleKey ?? '').trim().toUpperCase();
  const fxml = (input.targetFxml ?? '').trim().toLowerCase();
  const upperRef = ref.toUpperCase();

  let view: DeepLinkView | null = null;
  let canonical = rawMod;
  let resolvedAction: 'VIEW' | 'EDIT' | 'APPROVE' | 'PAYMENT' = input.action ?? 'VIEW';

  if (rawMod === 'SALE_EDITOR') {
    view = 'sale-editor';
    canonical = 'SALE_EDITOR';
  } else if (rawMod === 'PURCHASE_EDITOR') {
    view = 'purchase-editor';
    canonical = 'PURCHASE_EDITOR';
  } else if (
    rawMod === 'PAYMENT_RECEIPT' ||
    rawMod === 'SALES_PAYMENT' ||
    rawMod === 'PURCHASE_PAYMENT' ||
    rawMod === 'PAYMENT' ||
    rawMod === 'SETTLEMENT' ||
    rawMod === 'RECEIPT' ||
    fxml.includes('recordpayment') ||
    fxml.includes('purchasepayment') ||
    fxml.includes('paymenthistory') ||
    upperRef.startsWith('PAY-') ||
    upperRef.startsWith('PAY/') ||
    upperRef.startsWith('RCP/') ||
    upperRef.startsWith('REC/') ||
    upperRef.startsWith('SPAY') ||
    upperRef.startsWith('PPAY')
  ) {
    view = 'settlements';
    const isPurchasePay = rawMod.includes('PURCH') || fxml.includes('purchasepayment') || upperRef.startsWith('PPAY');
    canonical = isPurchasePay ? 'PURCHASE_PAYMENT' : 'PAYMENT_RECEIPT';
    resolvedAction = 'PAYMENT';
  } else if (upperRef.startsWith('PRF')) {
    view = rawMod.includes('PURCH') || fxml.includes('purchase') ? 'purchases' : 'sales';
    canonical = view === 'purchases' ? 'PURCHASE' : 'SALE';
    resolvedAction = 'PAYMENT';
  } else if (upperRef.startsWith('JV') || upperRef.startsWith('JRN') || rawMod === 'JOURNAL_ENTRY' || rawMod === 'JOURNAL') {
    view = 'finance';
    canonical = 'JOURNAL';
  } else if (rawMod === 'RETURN_REFUND') {
    view = upperRef.startsWith('PR/') || upperRef.startsWith('PU/') ? 'purchase-returns' : 'sales-returns';
    canonical = 'RETURN_REFUND';
  } else if (rawMod === 'PURCHASE_RECON' || fxml.includes('purchaserecon')) {
    view = 'purchase-recon';
    canonical = 'PURCHASE_RECON';
  } else if (rawMod === 'RECON_SUPPLIER' || fxml.includes('reconsupplier')) {
    view = 'recon-supplier';
    canonical = 'RECON_SUPPLIER';
  } else if (rawMod === 'STATEMENT_TX') {
    view = 'bank-statement';
    canonical = 'BANK_STATEMENT';
  } else if (rawMod === 'MANUAL_PAYMENT') {
    view = 'bank-entry';
    canonical = 'BANK_ENTRY';
  } else if (rawMod === 'BANK_RECON' || rawMod === 'BRS') {
    view = 'bank-brs';
    canonical = 'BANK_RECON';
  } else if (rawMod === 'FINANCIAL_STATEMENTS' || fxml.includes('financialstatements')) {
    view = 'financial-statements';
    canonical = 'FINANCIAL_STATEMENTS';
  } else if (rawMod === 'AGING_ANALYSIS' || fxml.includes('aginganalysis')) {
    view = 'aging-analysis';
    canonical = 'AGING_ANALYSIS';
  } else if (rawMod === 'COMPLIANCE' || rawMod === 'EWAY_BILL' || rawMod === 'EWAY') {
    view = 'eway-bill';
    canonical = 'COMPLIANCE';
  } else if (rawMod.includes('SALES_RETURN') || rawMod.includes('SALE RETURN') || fxml.includes('salesreturns') || upperRef.startsWith('SR/')) {
    view = 'sales-returns';
    canonical = 'SALES_RETURN';
  } else if (rawMod.includes('PURCHASE_RETURN') || rawMod.includes('PURCHASE RETURN') || fxml.includes('purchasereturn') || upperRef.startsWith('PR/')) {
    view = 'purchase-returns';
    canonical = 'PURCHASE_RETURN';
  } else if (rawMod.includes('CREDIT') || fxml.includes('creditnote') || upperRef.startsWith('CN/')) {
    view = 'credit-notes';
    canonical = 'CREDIT_NOTE';
  } else if (rawMod.includes('DEBIT') || fxml.includes('debitnote') || upperRef.startsWith('DN/')) {
    view = 'debit-notes';
    canonical = 'DEBIT_NOTE';
  } else if (rawMod.includes('QUOT') || fxml.includes('quotation') || upperRef.startsWith('QT/')) {
    view = 'quotations';
    canonical = 'QUOTATION';
  } else if (rawMod.includes('ENQ') || rawMod.includes('FEEDBACK') || fxml.includes('enquir') || upperRef.startsWith('ENQ')) {
    view = 'enquiries';
    canonical = 'ENQUIRY';
  } else if (rawMod.includes('CUST') || fxml.includes('customer') || upperRef.startsWith('CUS/')) {
    view = 'customers';
    canonical = 'CUSTOMER';
  } else if (rawMod.includes('SUPP') || fxml.includes('supplier') || upperRef.startsWith('SUP/')) {
    view = 'suppliers';
    canonical = 'SUPPLIER';
  } else if (rawMod.includes('SALE') || fxml.includes('saleslist') || fxml.includes('recordpayment') || upperRef.startsWith('IN/')) {
    view = 'sales';
    canonical = 'SALE';
  } else if (rawMod.includes('PURCH') || fxml.includes('purchaselist') || fxml.includes('purchasepayment') || upperRef.startsWith('PU/')) {
    view = 'purchases';
    canonical = 'PURCHASE';
  } else if (rawMod.includes('INVENT') || fxml.includes('inventory')) {
    view = 'inventory';
    canonical = 'INVENTORY';
  } else if (rawMod.includes('ITEM') || fxml.includes('itemmaster') || upperRef.startsWith('ITM/')) {
    view = 'items';
    canonical = 'ITEM';
  } else if (rawMod.includes('IMPORT') || fxml.includes('import.fxml')) {
    view = 'import';
    canonical = 'IMPORT';
  } else if (rawMod.includes('EXPENSE') || (rawMod === 'BANK' && upperRef === 'EXPENSE') || fxml.includes('bankexpense')) {
    view = 'expense-entry';
    canonical = 'EXPENSE';
  } else if (rawMod === 'BANK_ENTRY' || (rawMod === 'BANK' && upperRef === 'BANK_ENTRY')) {
    view = 'bank-entry';
    canonical = 'BANK_ENTRY';
  } else if (rawMod.includes('BANK') || fxml.includes('bankstatement')) {
    view = 'bank-statement';
    canonical = 'BANK_STATEMENT';
  } else if (rawMod.includes('FINANCE') || rawMod.includes('LEDGER')) {
    view = 'general-ledger';
    canonical = 'FINANCE';
  } else if (rawMod.includes('GST')) {
    view = 'gst-compliance';
    canonical = 'GST';
  } else if (rawMod.includes('EWAY')) {
    view = 'eway-bill';
    canonical = 'EWAY';
  } else if (rawMod.includes('CLIENTS_DIRECTORY') || rawMod.includes('CLIENT_DIRECTORY') || fxml.includes('clientsdirectory')) {
    view = 'clients-directory';
    canonical = 'CLIENTS_DIRECTORY';
  } else if (rawMod.includes('CLIENT_TEMPLATE') || fxml.includes('clienttemplate')) {
    view = 'client-templates';
    canonical = 'CLIENT_TEMPLATES';
  } else if (rawMod.includes('TALLY')) {
    view = 'tally-batches';
    canonical = 'TALLY';
  } else if (rawMod.includes('AUTOMAT')) {
    view = 'automation';
    canonical = 'AUTOMATION';
  } else if (rawMod.includes('BACKUP')) {
    view = 'backup-restore';
    canonical = 'BACKUP';
  } else if (rawMod.includes('DIAG')) {
    view = 'diagnostics';
    canonical = 'DIAGNOSTICS';
  } else if (rawMod.includes('APPROV') || rawMod.includes('MAKER')) {
    view = 'maker-checker';
    canonical = 'APPROVAL';
  } else if (rawMod.includes('REMIND') || fxml.includes('reminder')) {
    view = 'reminders';
    canonical = 'REMINDER';
  } else if (rawMod.includes('REMOTE')) {
    view = 'remote-access';
    canonical = 'REMOTE_ACCESS';
  } else if (rawMod.includes('TELEMETRY')) {
    view = 'server-telemetry';
    canonical = 'TELEMETRY';
  } else if (rawMod.includes('EXCEL_STUDIO') || fxml.includes('exceldesigner')) {
    view = 'excel-studio';
    canonical = 'EXCEL_STUDIO';
  } else if (rawMod.includes('DOCUMENT_STUDIO') || fxml.includes('documentstudio')) {
    view = 'document-studio';
    canonical = 'DOCUMENT_STUDIO';
  } else if (rawMod.includes('REPORT') || fxml.includes('reports') || fxml.includes('reportviewer')) {
    view = 'reports';
    canonical = 'REPORTS';
  } else if (rawMod.includes('DOWNLOAD') || fxml.includes('downloads')) {
    view = 'downloads';
    canonical = 'DOWNLOAD';
  } else if (rawMod.includes('AUDIT') || rawMod.includes('GOVERN')) {
    view = 'audit-trail';
    canonical = 'AUDIT';
  } else if (rawMod.includes('USER') || fxml.includes('useraccess')) {
    view = 'access';
    canonical = 'USER';
  } else if (rawMod.includes('COMMUNICAT') || fxml.includes('communicationcenter')) {
    view = 'communications';
    canonical = 'COMMUNICATION';
  } else if (rawMod.includes('MASTER') || fxml.includes('masterdata')) {
    view = 'masters';
    canonical = 'MASTER';
  } else if (rawMod.includes('SUPERADMIN') || rawMod.includes('CLIENT_REGISTRY') || rawMod.includes('LICENSE') || fxml.includes('clientregistry')) {
    view = 'superadmin';
    canonical = 'SUPERADMIN';
  } else if (rawMod.includes('SETTING') || fxml.includes('settings.fxml')) {
    view = 'settings';
    canonical = 'SETTINGS';
  } else if (rawMod.includes('PROFILE') || fxml.includes('profile.fxml')) {
    view = 'profile';
    canonical = 'PROFILE';
  }

  if (!view) return null;

  return {
    view,
    moduleKey: canonical || 'RECORD',
    reference: ref,
    recordId: input.recordId ?? null,
    action: resolvedAction,
    source: input.source ?? 'DeepLink',
    nonce: Date.now() + Math.random(),
  };
}

// eslint-disable-next-line react-refresh/only-export-components
export function writeHashRoute(view: DeepLinkView, ref?: string, id?: number | string | null): void {
  if (typeof window === 'undefined') return;
  const params = new URLSearchParams();
  if (ref && ref.trim()) params.set('ref', ref.trim());
  if (id !== undefined && id !== null && String(id).trim()) params.set('id', String(id));
  const qs = params.toString();
  const next = `#${view}${qs ? `?${qs}` : ''}`;
  if (window.location.hash !== next) {
    window.history.replaceState(null, '', next);
  }
}

// eslint-disable-next-line react-refresh/only-export-components
export function parseHashRoute(): { view: DeepLinkView | null; ref: string; id: string | null } {
  if (typeof window === 'undefined') return { view: null, ref: '', id: null };
  const raw = window.location.hash.replace(/^#/, '').trim();
  if (!raw) return { view: null, ref: '', id: null };
  const [viewPart, qsPart] = raw.split('?');
  const params = new URLSearchParams(qsPart ?? '');
  const validViews = new Set<string>([
    'dashboard', 'sales', 'sale-editor', 'quotations', 'enquiries', 'sales-returns', 'credit-notes',
    'customers', 'purchases', 'purchase-editor', 'purchase-returns', 'debit-notes', 'suppliers',
    'items', 'inventory', 'barcode', 'import', 'finance', 'general-ledger', 'financial-statements',
    'aging-analysis', 'settlements', 'banking', 'bank-entry', 'expense-entry', 'bank-statement',
    'bank-brs', 'purchase-recon', 'recon-supplier', 'compliance', 'gst-compliance', 'eway-bill',
    'tally-batches', 'clients-directory', 'client-templates', 'collab', 'maker-checker', 'governance', 'audit-trail', 'automation',
    'backup-restore', 'diagnostics', 'downloads', 'reports', 'document-studio', 'excel-studio', 'reminders', 'communications', 'superadmin', 'remote-access', 'server-telemetry', 'settings', 'masters', 'access',
    'profile', 'ui-kit',
  ]);
  const v = viewPart && validViews.has(viewPart) ? (viewPart as DeepLinkView) : null;
  return { view: v, ref: params.get('ref') ?? '', id: params.get('id') };
}

interface DeepLinkContextValue {
  pending: DeepLinkTarget | null;
  openDeepLink: (input: Parameters<typeof resolveDeepLinkTarget>[0]) => boolean;
  consumeForView: (view: DeepLinkView) => DeepLinkTarget | null;
  clearPending: () => void;
}

const DeepLinkContext = createContext<DeepLinkContextValue | null>(null);

export function DeepLinkProvider({
  onNavigateView,
  children,
}: {
  onNavigateView: (view: DeepLinkView) => void;
  children: ReactNode;
}) {
  const [pending, setPending] = useState<DeepLinkTarget | null>(() => {
    const parsed = parseHashRoute();
    if (parsed.view && (parsed.ref || parsed.id)) {
      return {
        view: parsed.view,
        moduleKey: parsed.view.toUpperCase(),
        reference: parsed.ref,
        recordId: parsed.id,
        action: 'VIEW',
        source: 'URL Hash',
        nonce: Date.now(),
      };
    }
    return null;
  });

  const openDeepLink = useCallback(
    (input: Parameters<typeof resolveDeepLinkTarget>[0]) => {
      const target = resolveDeepLinkTarget(input);
      if (!target) return false;
      setPending(target);
      writeHashRoute(target.view, target.reference, target.recordId);
      onNavigateView(target.view);
      return true;
    },
    [onNavigateView]
  );

  const consumeForView = useCallback(
    (view: DeepLinkView) => {
      if (!pending || pending.view !== view) return null;
      setPending(null);
      return pending;
    },
    [pending]
  );

  const clearPending = useCallback(() => setPending(null), []);

  const value = useMemo(
    () => ({ pending, openDeepLink, consumeForView, clearPending }),
    [pending, openDeepLink, consumeForView, clearPending]
  );

  return <DeepLinkContext.Provider value={value}>{children}</DeepLinkContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useDeepLink(): DeepLinkContextValue {
  const ctx = useContext(DeepLinkContext);
  if (!ctx) {
    return {
      pending: null,
      openDeepLink: () => false,
      consumeForView: () => null,
      clearPending: () => undefined,
    };
  }
  return ctx;
}
