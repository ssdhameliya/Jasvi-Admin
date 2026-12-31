import { useState } from 'react';
import { ErpButton } from '../../components/erp/ErpControls';
import { WorkspaceSplitTemplate } from '../../components/templates/PageTemplates';
import { useDeepLink } from '../../core/navigation/deepLinkRouter';
import { BankStatementView } from './components/BankStatementView';
import { BankExpenseView, PurchaseReconView, ReconSupplierView } from './components/BankExpenseReconView';

type BankWs = 'STATEMENT' | 'BRS' | 'EXPENSE' | 'PURCHASE_RECON' | 'RECON_SUPPLIERS';

export function BankingReconPage() {
  const [ws, setWs] = useState<BankWs>('STATEMENT');
  const { openDeepLink } = useDeepLink();

  return (
    <WorkspaceSplitTemplate
      title="Banking, Expenses, BRS & Purchase Recon"
      subtitle="1:1 Jasvi-Desktop Bank Statement, BRS, Bank/Expense Entry, Purchase Recon & Recon Suppliers"
      icon="bank"
      actions={
        <ErpButton roleVariant="secondary" size="sm" icon="tax" onClick={() => openDeepLink({ moduleKey: 'GST', reference: '', source: 'Banking & Recon' })}>
          Open GSTR-2B (Compliance)
        </ErpButton>
      }
      listPane={
        <div className="flex flex-col gap-1.5">
          {([
            ['STATEMENT', 'Bank Statement'],
            ['BRS', 'BRS Reconciliation'],
            ['EXPENSE', 'Bank & Expense Entry'],
            ['PURCHASE_RECON', 'Purchase Recon (Bank)'],
            ['RECON_SUPPLIERS', 'Recon Suppliers'],
          ] as const).map(([k, lbl]) => (
            <ErpButton key={k} roleVariant={ws === k ? 'primary' : 'ghost'} size="sm" className="w-full justify-start" onClick={() => setWs(k)}>
              {lbl}
            </ErpButton>
          ))}
        </div>
      }
      editorPane={
        ws === 'STATEMENT' ? (
          <BankStatementView mode="STATEMENT" />
        ) : ws === 'BRS' ? (
          <BankStatementView mode="BRS" />
        ) : ws === 'EXPENSE' ? (
          <BankExpenseView />
        ) : ws === 'PURCHASE_RECON' ? (
          <PurchaseReconView />
        ) : (
          <ReconSupplierView />
        )
      }
    />
  );
}
