import { useState } from 'react';
import { ErpIcon } from '../../components/erp/ErpControls';
import type { IconKey } from '../../core/ui/iconRegistry';
import { BankStatementView } from './components/BankStatementView';
import { BankExpenseView, PurchaseReconView, ReconSupplierView } from './components/BankExpenseReconView';

export type BankViewKey = 'STATEMENT' | 'BRS' | 'BANK_ENTRY' | 'EXPENSE_ENTRY' | 'PURCHASE_RECON' | 'RECON_SUPPLIERS';

const META: Record<BankViewKey, { title: string; subtitle: string; icon: IconKey }> = {
  STATEMENT: { title: 'Bank Statement', subtitle: 'Statement imports, smart auto-matching, rules engine & GL reconciliation', icon: 'bank' },
  BRS: { title: 'BRS Reconciliation', subtitle: 'Export & verify Bank vs books vs GL (102x) reconciliation summary and uncleared items', icon: 'reconcile' },
  BANK_ENTRY: { title: 'Bank Entry', subtitle: 'Manage all bank transactions in one place', icon: 'bank' },
  EXPENSE_ENTRY: { title: 'Expense Entry', subtitle: 'Manage and track all your business expenses', icon: 'payment' },
  PURCHASE_RECON: { title: 'Purchase Recon', subtitle: 'Independent purchase invoice reconciliation against Bank Statement', icon: 'reconcile' },
  RECON_SUPPLIERS: { title: 'Recon Supplier', subtitle: 'Independent supplier master used only by Purchase Recon', icon: 'supplier' },
};

export function BankingReconPage({ view = 'STATEMENT' }: { view?: BankViewKey }) {
  const [bankExpenseMode, setBankExpenseMode] = useState<'BANK' | 'EXPENSE'>(view === 'EXPENSE_ENTRY' ? 'EXPENSE' : 'BANK');
  const [prevView, setPrevView] = useState<BankViewKey>(view);
  if (prevView !== view) {
    setPrevView(view);
    if (view === 'BANK_ENTRY') setBankExpenseMode('BANK');
    if (view === 'EXPENSE_ENTRY') setBankExpenseMode('EXPENSE');
  }

  const effectiveKey: BankViewKey =
    view === 'BANK_ENTRY' || view === 'EXPENSE_ENTRY'
      ? (bankExpenseMode === 'EXPENSE' ? 'EXPENSE_ENTRY' : 'BANK_ENTRY')
      : view;
  const meta = META[effectiveKey];

  return (
    <div className="erp-page-fullwidth">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ErpIcon name={meta.icon} size={22} tone="purple" />
          <div>
            <h1 className="m-0 text-lg font-extrabold">{meta.title}</h1>
            <div className="text-xs erp-fg-neutral">{meta.subtitle}</div>
          </div>
        </div>
      </div>

      <section className="erp-card p-4">
        {view === 'STATEMENT' ? (
          <BankStatementView mode="STATEMENT" />
        ) : view === 'BRS' ? (
          <BankStatementView mode="BRS" />
        ) : view === 'BANK_ENTRY' ? (
          <BankExpenseView key="BANK" initialMode="BANK" onModeChange={setBankExpenseMode} />
        ) : view === 'EXPENSE_ENTRY' ? (
          <BankExpenseView key="EXPENSE" initialMode="EXPENSE" onModeChange={setBankExpenseMode} />
        ) : view === 'PURCHASE_RECON' ? (
          <PurchaseReconView />
        ) : (
          <ReconSupplierView />
        )}
      </section>
    </div>
  );
}
