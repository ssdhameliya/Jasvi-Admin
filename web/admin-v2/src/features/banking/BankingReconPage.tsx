import { ErpButton, ErpIcon } from '../../components/erp/ErpControls';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { BankStatementView } from './components/BankStatementView';
import { BankExpenseView, PurchaseReconView, ReconSupplierView } from './components/BankExpenseReconView';

export type BankViewKey = 'STATEMENT' | 'BRS' | 'BANK_ENTRY' | 'EXPENSE_ENTRY' | 'PURCHASE_RECON' | 'RECON_SUPPLIERS';

const META: Record<BankViewKey, { title: string; subtitle: string }> = {
  STATEMENT: { title: 'Bank Statement', subtitle: 'Statement imports, smart auto-matching, rules engine & GL reconciliation' },
  BRS: { title: 'BRS Reconciliation', subtitle: 'Bank vs books vs GL (102x) reconciliation summary and uncleared items' },
  BANK_ENTRY: { title: 'Bank Entry', subtitle: 'Deposits, withdrawals & bank transactions wired to /api/operations/finance/*' },
  EXPENSE_ENTRY: { title: 'Expense Entry', subtitle: 'Operating expenses, bills & reconciliation links' },
  PURCHASE_RECON: { title: 'Purchase Recon (Bank)', subtitle: 'Purchase invoice vs bank statement reconciliation register' },
  RECON_SUPPLIERS: { title: 'Recon Supplier Master', subtitle: 'Independent supplier registry & linked recon records' },
};

export function BankingReconPage({ view = 'STATEMENT' }: { view?: BankViewKey }) {
  const { openDeepLink } = useDeepLink();
  const meta = META[view];

  return (
    <div className="erp-page-fullwidth">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ErpIcon name="bank" size={22} tone="purple" />
          <div>
            <h1 className="m-0 text-lg font-extrabold">{meta.title}</h1>
            <div className="text-xs erp-fg-neutral">{meta.subtitle}</div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <ErpButton roleVariant="secondary" size="sm" icon="tax" onClick={() => openDeepLink({ moduleKey: 'GST', reference: '', source: 'Banking & Recon' })}>
            Open GSTR-2B (Compliance)
          </ErpButton>
        </div>
      </div>

      <section className="erp-card p-4">
        {view === 'STATEMENT' ? (
          <BankStatementView mode="STATEMENT" />
        ) : view === 'BRS' ? (
          <BankStatementView mode="BRS" />
        ) : view === 'BANK_ENTRY' ? (
          <BankExpenseView key="BANK" initialMode="BANK" />
        ) : view === 'EXPENSE_ENTRY' ? (
          <BankExpenseView key="EXPENSE" initialMode="EXPENSE" />
        ) : view === 'PURCHASE_RECON' ? (
          <PurchaseReconView />
        ) : (
          <ReconSupplierView />
        )}
      </section>
    </div>
  );
}
